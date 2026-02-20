'use client'

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { callAIAgent, uploadFiles } from '@/lib/aiAgent'
import { useRAGKnowledgeBase } from '@/lib/ragKnowledgeBase'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogDescription } from '@/components/ui/dialog'
import { FiUpload, FiSearch, FiFileText, FiDownload, FiTrash2, FiEdit3, FiCheck, FiX, FiCalendar, FiFilter, FiRefreshCw, FiAlertCircle, FiCheckCircle, FiLoader, FiMenu, FiChevronLeft, FiChevronRight, FiFile, FiDatabase, FiTruck, FiDollarSign, FiList, FiSun, FiMoon, FiPlus, FiSave, FiClock } from 'react-icons/fi'

// ====================== CONSTANTS ======================
const DDT_EXTRACTION_AGENT_ID = '6998ab3a367af243ce71625c'
const BILLING_SUMMARY_AGENT_ID = '6998ab505a9c7fdff31ee63e'
const RAG_ID = '6998ab22e12ce168202f02e5'
const STORAGE_KEY = 'ddt_manager_records'

// ====================== TYPES ======================
type ViewType = 'registrazione' | 'registro' | 'fatturazione' | 'corrispondenze'
type ShiftType = 'Mattino' | 'Pomeriggio'
type RecordStatus = 'estratto' | 'verificato' | 'confermato' | 'errore' | 'non_abbinato'
type SortDirection = 'asc' | 'desc'

interface DDTRecord {
  id: string
  data: string
  giro: ShiftType
  mittente: string
  partner: string
  numero_ddt: string
  stato: RecordStatus
  note?: string
  confirmed: boolean
  createdAt: string
}

interface StatusMessage {
  type: 'success' | 'error' | 'info'
  message: string
}

interface BillingPartner {
  partner: string
  dettaglio_mittenti: Array<{
    mittente: string
    numero_stop: number
    totale_ddt: number
    numeri_ddt: string[]
  }>
  totale_stop_partner: number
  totale_ddt_partner: number
}

interface ArtifactFile {
  file_url: string
  name: string
  format_type: string
}

// ====================== ERROR BOUNDARY ======================
class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, error: '' }
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error: error.message }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
          <div className="text-center p-8 max-w-md">
            <h2 className="text-xl font-semibold mb-2">Qualcosa non ha funzionato</h2>
            <p className="text-muted-foreground mb-4 text-sm">{this.state.error}</p>
            <button
              onClick={() => this.setState({ hasError: false, error: '' })}
              className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm"
            >
              Riprova
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

// ====================== HELPERS ======================
function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).substring(2, 9)
}

function formatDate(dateStr: string): string {
  if (!dateStr) return ''
  try {
    const parts = dateStr.split('-')
    if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`
    return dateStr
  } catch {
    return dateStr
  }
}

function renderMarkdown(text: string) {
  if (!text) return null
  return (
    <div className="space-y-2">
      {text.split('\n').map((line, i) => {
        if (line.startsWith('### ')) return <h4 key={i} className="font-semibold text-sm mt-3 mb-1">{line.slice(4)}</h4>
        if (line.startsWith('## ')) return <h3 key={i} className="font-semibold text-base mt-3 mb-1">{line.slice(3)}</h3>
        if (line.startsWith('# ')) return <h2 key={i} className="font-bold text-lg mt-4 mb-2">{line.slice(2)}</h2>
        if (line.startsWith('- ') || line.startsWith('* ')) return <li key={i} className="ml-4 list-disc text-sm">{formatInline(line.slice(2))}</li>
        if (/^\d+\.\s/.test(line)) return <li key={i} className="ml-4 list-decimal text-sm">{formatInline(line.replace(/^\d+\.\s/, ''))}</li>
        if (!line.trim()) return <div key={i} className="h-1" />
        return <p key={i} className="text-sm">{formatInline(line)}</p>
      })}
    </div>
  )
}

function formatInline(text: string) {
  const parts = text.split(/\*\*(.*?)\*\*/g)
  if (parts.length === 1) return text
  return parts.map((part, i) =>
    i % 2 === 1 ? <strong key={i} className="font-semibold">{part}</strong> : part
  )
}

function getStatusBadgeClasses(stato: RecordStatus): string {
  switch (stato) {
    case 'estratto': return 'bg-amber-900/40 text-amber-400 border-amber-700/50'
    case 'verificato': return 'bg-emerald-900/40 text-emerald-400 border-emerald-700/50'
    case 'confermato': return 'bg-emerald-900/50 text-emerald-300 border-emerald-600/50'
    case 'errore': return 'bg-red-900/40 text-red-400 border-red-700/50'
    case 'non_abbinato': return 'bg-zinc-800/60 text-zinc-400 border-zinc-600/50'
    default: return 'bg-zinc-800/60 text-zinc-400 border-zinc-600/50'
  }
}

function getStatusLabel(stato: RecordStatus): string {
  switch (stato) {
    case 'estratto': return 'Estratto'
    case 'verificato': return 'Verificato'
    case 'confermato': return 'Confermato'
    case 'errore': return 'Errore'
    case 'non_abbinato': return 'Non abbinato'
    default: return stato
  }
}

function downloadCSV(data: DDTRecord[], filename: string) {
  const headers = ['Data', 'Giro', 'Mittente', 'Partner', 'N. DDT', 'Stato', 'Note']
  const rows = data.map(r => [r.data, r.giro, r.mittente, r.partner, r.numero_ddt, r.stato, r.note ?? ''])
  const csvContent = [headers.join(';'), ...rows.map(r => r.map(c => `"${c}"`).join(';'))].join('\n')
  const bom = '\uFEFF'
  const blob = new Blob([bom + csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

// ====================== STATUS MESSAGE COMPONENT ======================
function InlineStatus({ statusMessage, onDismiss }: { statusMessage: StatusMessage | null; onDismiss?: () => void }) {
  if (!statusMessage) return null
  return (
    <div className={cn(
      'flex items-center gap-2 p-3 rounded-lg text-sm transition-all duration-300',
      statusMessage.type === 'success' && 'bg-emerald-900/30 text-emerald-400 border border-emerald-800',
      statusMessage.type === 'error' && 'bg-red-900/30 text-red-400 border border-red-800',
      statusMessage.type === 'info' && 'bg-amber-900/30 text-amber-400 border border-amber-800'
    )}>
      {statusMessage.type === 'success' && <FiCheckCircle className="flex-shrink-0" />}
      {statusMessage.type === 'error' && <FiAlertCircle className="flex-shrink-0" />}
      {statusMessage.type === 'info' && <FiLoader className="animate-spin flex-shrink-0" />}
      <span className="flex-1">{statusMessage.message}</span>
      {onDismiss && (
        <button onClick={onDismiss} className="ml-2 hover:opacity-70 transition-opacity">
          <FiX size={14} />
        </button>
      )}
    </div>
  )
}

// ====================== SAMPLE DATA ======================
function getSampleRecords(): DDTRecord[] {
  const today = new Date()
  const todayStr = today.toISOString().split('T')[0]
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  const yesterdayStr = yesterday.toISOString().split('T')[0]

  return [
    { id: generateId(), data: todayStr, giro: 'Mattino', mittente: 'Trasporti Rossi S.r.l.', partner: 'GLS Italy', numero_ddt: 'DDT-2025-001234', stato: 'confermato', confirmed: true, createdAt: new Date().toISOString() },
    { id: generateId(), data: todayStr, giro: 'Mattino', mittente: 'Logistica Bianchi', partner: 'BRT Corriere Espresso', numero_ddt: 'DDT-2025-001235', stato: 'confermato', confirmed: true, createdAt: new Date().toISOString() },
    { id: generateId(), data: todayStr, giro: 'Pomeriggio', mittente: 'Spedizioni Verdi S.p.A.', partner: 'DHL Express', numero_ddt: 'DDT-2025-001236', stato: 'verificato', confirmed: false, createdAt: new Date().toISOString() },
    { id: generateId(), data: yesterdayStr, giro: 'Mattino', mittente: 'Express Delivery Co.', partner: 'UPS Italia', numero_ddt: 'DDT-2025-001230', stato: 'confermato', confirmed: true, createdAt: new Date().toISOString() },
    { id: generateId(), data: yesterdayStr, giro: 'Pomeriggio', mittente: 'Fast Cargo S.r.l.', partner: 'TNT/FedEx', numero_ddt: 'DDT-2025-001231', stato: 'estratto', note: 'Verifica manuale necessaria', confirmed: false, createdAt: new Date().toISOString() },
    { id: generateId(), data: yesterdayStr, giro: 'Pomeriggio', mittente: 'Trasporti Rossi S.r.l.', partner: '', numero_ddt: 'DDT-2025-001232', stato: 'non_abbinato', note: 'Mittente non trovato in tabella', confirmed: false, createdAt: new Date().toISOString() },
  ]
}

// ====================== SIDEBAR COMPONENT ======================
function Sidebar({
  currentView,
  setCurrentView,
  sidebarOpen,
  setSidebarOpen,
  activeAgentId,
}: {
  currentView: ViewType
  setCurrentView: (v: ViewType) => void
  sidebarOpen: boolean
  setSidebarOpen: (v: boolean) => void
  activeAgentId: string | null
}) {
  const navItems: Array<{ key: ViewType; label: string; icon: React.ReactNode }> = [
    { key: 'registrazione', label: 'Registrazione DDT', icon: <FiUpload size={18} /> },
    { key: 'registro', label: 'Registro DDT', icon: <FiList size={18} /> },
    { key: 'fatturazione', label: 'Fatturazione', icon: <FiDollarSign size={18} /> },
    { key: 'corrispondenze', label: 'Gestione Corrispondenze', icon: <FiDatabase size={18} /> },
  ]

  return (
    <>
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <aside className={cn(
        'fixed lg:static top-0 left-0 z-40 h-screen flex flex-col border-r border-border transition-all duration-300',
        sidebarOpen ? 'w-64 translate-x-0' : 'w-0 lg:w-16 -translate-x-full lg:translate-x-0'
      )} style={{ backgroundColor: 'hsl(20, 28%, 6%)' }}>
        <div className={cn('flex items-center gap-3 p-4 border-b border-border min-h-[64px]', !sidebarOpen && 'lg:justify-center')}>
          {sidebarOpen && (
            <>
              <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: 'hsl(36, 60%, 31%)' }}>
                <FiTruck size={16} className="text-white" />
              </div>
              <span className="font-serif font-semibold text-foreground tracking-wide text-lg">DDT Manager</span>
            </>
          )}
          {!sidebarOpen && (
            <div className="hidden lg:flex w-8 h-8 rounded-lg items-center justify-center" style={{ backgroundColor: 'hsl(36, 60%, 31%)' }}>
              <FiTruck size={16} className="text-white" />
            </div>
          )}
        </div>
        <nav className="flex-1 p-3 space-y-1 overflow-hidden">
          {navItems.map((item) => (
            <button
              key={item.key}
              onClick={() => {
                setCurrentView(item.key)
                setSidebarOpen(false)
              }}
              className={cn(
                'w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-200',
                currentView === item.key
                  ? 'text-accent-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              )}
              style={currentView === item.key ? { backgroundColor: 'hsl(20, 18%, 12%)' } : undefined}
              title={item.label}
            >
              <span className="flex-shrink-0">{item.icon}</span>
              {sidebarOpen && <span className="truncate">{item.label}</span>}
            </button>
          ))}
        </nav>
        <div className={cn('p-3 border-t border-border', !sidebarOpen && 'hidden lg:block')}>
          <div className="space-y-2">
            <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
              {sidebarOpen ? (
                <>
                  <div className={cn('w-2 h-2 rounded-full', activeAgentId ? 'bg-amber-400 animate-pulse' : 'bg-emerald-500')} />
                  <span>{activeAgentId ? 'Elaborazione in corso...' : 'Sistema pronto'}</span>
                </>
              ) : (
                <div className={cn('w-2 h-2 rounded-full mx-auto', activeAgentId ? 'bg-amber-400 animate-pulse' : 'bg-emerald-500')} />
              )}
            </div>
          </div>
        </div>
      </aside>
    </>
  )
}

// ====================== HEADER COMPONENT ======================
function AppHeader({
  sidebarOpen,
  setSidebarOpen,
  shift,
  setShift,
  sampleData,
  setSampleData,
}: {
  sidebarOpen: boolean
  setSidebarOpen: (v: boolean) => void
  shift: ShiftType
  setShift: (s: ShiftType) => void
  sampleData: boolean
  setSampleData: (v: boolean) => void
}) {
  return (
    <header className="sticky top-0 z-20 h-16 border-b border-border flex items-center justify-between px-4 lg:px-6" style={{ backgroundColor: 'hsl(20, 25%, 7%)' }}>
      <div className="flex items-center gap-3">
        <button
          onClick={() => setSidebarOpen(!sidebarOpen)}
          className="p-2 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
        >
          <FiMenu size={20} />
        </button>
        <h1 className="font-serif font-semibold text-lg tracking-wide text-foreground hidden sm:block">DDT Manager</h1>
      </div>
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-secondary">
          <button
            onClick={() => setShift('Mattino')}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all duration-200',
              shift === 'Mattino' ? 'text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            )}
            style={shift === 'Mattino' ? { backgroundColor: 'hsl(36, 60%, 31%)' } : undefined}
          >
            <FiSun size={12} />
            <span>Mattino</span>
          </button>
          <button
            onClick={() => setShift('Pomeriggio')}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all duration-200',
              shift === 'Pomeriggio' ? 'text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            )}
            style={shift === 'Pomeriggio' ? { backgroundColor: 'hsl(36, 60%, 31%)' } : undefined}
          >
            <FiMoon size={12} />
            <span>Pomeriggio</span>
          </button>
        </div>
        <Separator orientation="vertical" className="h-6" />
        <label className="flex items-center gap-2 cursor-pointer select-none">
          <span className="text-xs text-muted-foreground">Dati esempio</span>
          <div
            onClick={() => setSampleData(!sampleData)}
            className={cn(
              'relative w-9 h-5 rounded-full transition-colors duration-200 cursor-pointer',
              sampleData ? 'bg-amber-600' : 'bg-secondary'
            )}
          >
            <div className={cn(
              'absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform duration-200',
              sampleData ? 'translate-x-4' : 'translate-x-0.5'
            )} />
          </div>
        </label>
      </div>
    </header>
  )
}

// ====================== SCREEN 1: REGISTRAZIONE DDT ======================
function RegistrazioneDDT({
  ddtRecords,
  setDdtRecords,
  shift,
  sampleData,
  activeAgentId,
  setActiveAgentId,
}: {
  ddtRecords: DDTRecord[]
  setDdtRecords: React.Dispatch<React.SetStateAction<DDTRecord[]>>
  shift: ShiftType
  sampleData: boolean
  activeAgentId: string | null
  setActiveAgentId: (id: string | null) => void
}) {
  const [selectedDate, setSelectedDate] = useState('')
  const [pendingFiles, setPendingFiles] = useState<File[]>([])
  const [processing, setProcessing] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [extractedRecords, setExtractedRecords] = useState<DDTRecord[]>([])
  const [statusMessage, setStatusMessage] = useState<StatusMessage | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editValues, setEditValues] = useState<{ mittente: string; partner: string; numero_ddt: string }>({ mittente: '', partner: '', numero_ddt: '' })
  const [isDragging, setIsDragging] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!selectedDate) {
      const today = new Date()
      const y = today.getFullYear()
      const m = String(today.getMonth() + 1).padStart(2, '0')
      const d = String(today.getDate()).padStart(2, '0')
      setSelectedDate(`${y}-${m}-${d}`)
    }
  }, [selectedDate])

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    const files = Array.from(e.dataTransfer.files).filter(f => f.type === 'application/pdf')
    if (files.length > 0) {
      setPendingFiles(prev => [...prev, ...files])
    } else {
      setStatusMessage({ type: 'error', message: 'Solo file PDF sono accettati.' })
    }
  }, [])

  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).filter(f => f.type === 'application/pdf')
    if (files.length > 0) {
      setPendingFiles(prev => [...prev, ...files])
    }
    if (e.target) e.target.value = ''
  }, [])

  const removeFile = useCallback((index: number) => {
    setPendingFiles(prev => prev.filter((_, i) => i !== index))
  }, [])

  const handleElabora = useCallback(async () => {
    if (pendingFiles.length === 0) {
      setStatusMessage({ type: 'error', message: 'Seleziona almeno un file PDF da elaborare.' })
      return
    }
    if (!selectedDate) {
      setStatusMessage({ type: 'error', message: 'Seleziona una data.' })
      return
    }

    setProcessing(true)
    setActiveAgentId(DDT_EXTRACTION_AGENT_ID)
    setStatusMessage({ type: 'info', message: `Caricamento di ${pendingFiles.length} file in corso...` })
    setUploadProgress(10)

    try {
      const uploadResult = await uploadFiles(pendingFiles)
      setUploadProgress(40)

      if (!uploadResult.success || !Array.isArray(uploadResult.asset_ids) || uploadResult.asset_ids.length === 0) {
        setStatusMessage({ type: 'error', message: `Errore nel caricamento dei file: ${uploadResult.error ?? 'Nessun asset caricato'}` })
        setProcessing(false)
        setActiveAgentId(null)
        return
      }

      setStatusMessage({ type: 'info', message: 'Analisi dei DDT in corso con AI...' })
      setUploadProgress(60)

      const message = `Analizza ed estrai i DDT dai documenti caricati. Data di riferimento: ${selectedDate}. Turno: ${shift}. Numero di file: ${pendingFiles.length}.`

      const result = await callAIAgent(message, DDT_EXTRACTION_AGENT_ID, { assets: uploadResult.asset_ids })
      setUploadProgress(90)

      if (result.success) {
        const agentData = result?.response?.result
        const records = Array.isArray(agentData?.ddt_records) ? agentData.ddt_records : []

        const newRecords: DDTRecord[] = records.map((rec: Record<string, unknown>) => ({
          id: generateId(),
          data: selectedDate,
          giro: shift,
          mittente: (rec?.mittente as string) ?? 'N/D',
          partner: (rec?.partner as string) ?? '',
          numero_ddt: (rec?.numero_ddt as string) ?? 'N/D',
          stato: ((rec?.stato as string) ?? 'estratto') as RecordStatus,
          note: (rec?.note as string) ?? '',
          confirmed: false,
          createdAt: new Date().toISOString(),
        }))

        setExtractedRecords(newRecords)
        const totElaborati = agentData?.totale_elaborati ?? newRecords.length
        const totAbbinati = agentData?.totale_abbinati ?? 0
        const totNonAbbinati = agentData?.totale_non_abbinati ?? 0

        setStatusMessage({
          type: 'success',
          message: `${totElaborati} DDT elaborati. ${totAbbinati} abbinati, ${totNonAbbinati} non abbinati.`,
        })
      } else {
        setStatusMessage({ type: 'error', message: `Errore nell'analisi: ${result.error ?? 'Errore sconosciuto'}` })
      }
    } catch (err) {
      setStatusMessage({ type: 'error', message: `Errore: ${err instanceof Error ? err.message : 'Errore imprevisto'}` })
    } finally {
      setUploadProgress(100)
      setProcessing(false)
      setActiveAgentId(null)
      setTimeout(() => setUploadProgress(0), 1000)
    }
  }, [pendingFiles, selectedDate, shift, setActiveAgentId])

  const startEdit = useCallback((record: DDTRecord) => {
    setEditingId(record.id)
    setEditValues({ mittente: record.mittente, partner: record.partner, numero_ddt: record.numero_ddt })
  }, [])

  const saveEdit = useCallback((recordId: string) => {
    setExtractedRecords(prev => prev.map(r =>
      r.id === recordId ? { ...r, ...editValues, stato: 'verificato' as RecordStatus } : r
    ))
    setEditingId(null)
  }, [editValues])

  const cancelEdit = useCallback(() => {
    setEditingId(null)
  }, [])

  const confirmAndSave = useCallback(() => {
    const confirmed = extractedRecords.map(r => ({ ...r, confirmed: true, stato: 'confermato' as RecordStatus }))
    setDdtRecords(prev => [...prev, ...confirmed])
    setExtractedRecords([])
    setPendingFiles([])
    setStatusMessage({ type: 'success', message: `${confirmed.length} DDT confermati e salvati con successo.` })
  }, [extractedRecords, setDdtRecords])

  const todayRecords = ddtRecords.filter(r => r.data === selectedDate)
  const displayRecords = sampleData && extractedRecords.length === 0 ? getSampleRecords().filter(r => r.data === r.data).slice(0, 3) : extractedRecords

  const uniqueMittenti = new Set(displayRecords.map(r => r.mittente))
  const uniquePartners = new Set(displayRecords.map(r => r.partner).filter(Boolean))

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card className="shadow-lg border-border">
            <CardHeader className="pb-4">
              <CardTitle className="font-serif tracking-wide text-lg">Carica DDT</CardTitle>
              <CardDescription className="text-muted-foreground">Carica i documenti di trasporto scansionati per l&apos;elaborazione automatica</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-sm font-medium">Data</Label>
                  <div className="relative">
                    <FiCalendar className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={14} />
                    <Input
                      type="date"
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value)}
                      className="pl-9 bg-input border-border"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium">Turno</Label>
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-secondary h-10">
                    <button
                      onClick={() => {}}
                      className={cn(
                        'flex-1 flex items-center justify-center gap-1.5 rounded-md text-xs font-medium h-full transition-all',
                        shift === 'Mattino' ? 'text-primary-foreground shadow-sm' : 'text-muted-foreground'
                      )}
                      style={shift === 'Mattino' ? { backgroundColor: 'hsl(36, 60%, 31%)' } : undefined}
                    >
                      <FiSun size={12} />
                      Mattino
                    </button>
                    <button
                      onClick={() => {}}
                      className={cn(
                        'flex-1 flex items-center justify-center gap-1.5 rounded-md text-xs font-medium h-full transition-all',
                        shift === 'Pomeriggio' ? 'text-primary-foreground shadow-sm' : 'text-muted-foreground'
                      )}
                      style={shift === 'Pomeriggio' ? { backgroundColor: 'hsl(36, 60%, 31%)' } : undefined}
                    >
                      <FiMoon size={12} />
                      Pomeriggio
                    </button>
                  </div>
                </div>
              </div>

              <div
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true) }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={cn(
                  'border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-all duration-200',
                  isDragging ? 'border-amber-500 bg-amber-900/10' : 'border-border hover:border-muted-foreground'
                )}
              >
                <FiUpload className="mx-auto mb-3 text-muted-foreground" size={32} />
                <p className="text-sm font-medium text-foreground mb-1">
                  Trascina qui i file PDF oppure clicca per selezionare
                </p>
                <p className="text-xs text-muted-foreground">
                  Supporta file PDF - Scansioni DDT
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf"
                  multiple
                  onChange={handleFileSelect}
                  className="hidden"
                />
              </div>

              {pendingFiles.length > 0 && (
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground">{pendingFiles.length} file selezionati</Label>
                  <div className="space-y-1.5 max-h-32 overflow-y-auto">
                    {pendingFiles.map((file, i) => (
                      <div key={`${file.name}-${i}`} className="flex items-center justify-between p-2 rounded-md bg-secondary text-sm">
                        <div className="flex items-center gap-2 truncate">
                          <FiFile size={14} className="text-muted-foreground flex-shrink-0" />
                          <span className="truncate">{file.name}</span>
                          <span className="text-xs text-muted-foreground flex-shrink-0">({(file.size / 1024).toFixed(0)} KB)</span>
                        </div>
                        <button onClick={() => removeFile(i)} className="text-muted-foreground hover:text-red-400 transition-colors p-1">
                          <FiX size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {uploadProgress > 0 && (
                <Progress value={uploadProgress} className="h-2" />
              )}

              <InlineStatus statusMessage={statusMessage} onDismiss={() => setStatusMessage(null)} />

              <Button
                onClick={handleElabora}
                disabled={processing || pendingFiles.length === 0}
                className="w-full font-medium tracking-wide"
                style={{ backgroundColor: 'hsl(36, 60%, 31%)', color: 'hsl(35, 20%, 95%)' }}
              >
                {processing ? (
                  <>
                    <FiLoader className="mr-2 animate-spin" size={16} />
                    Elaborazione in corso...
                  </>
                ) : (
                  <>
                    <FiFileText className="mr-2" size={16} />
                    Elabora DDT
                  </>
                )}
              </Button>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="shadow-lg border-border">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3 mb-2">
                <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ backgroundColor: 'hsl(36, 60%, 31%, 0.2)' }}>
                  <FiFileText size={18} style={{ color: 'hsl(36, 60%, 45%)' }} />
                </div>
                <div>
                  <p className="text-2xl font-semibold font-mono">{displayRecords.length}</p>
                  <p className="text-xs text-muted-foreground">DDT elaborati</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="shadow-lg border-border">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3 mb-2">
                <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ backgroundColor: 'hsl(200, 50%, 20%, 0.3)' }}>
                  <FiTruck size={18} style={{ color: 'hsl(200, 60%, 55%)' }} />
                </div>
                <div>
                  <p className="text-2xl font-semibold font-mono">{uniqueMittenti.size}</p>
                  <p className="text-xs text-muted-foreground">Mittenti unici</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="shadow-lg border-border">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3 mb-2">
                <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ backgroundColor: 'hsl(140, 40%, 20%, 0.3)' }}>
                  <FiCheckCircle size={18} style={{ color: 'hsl(140, 50%, 50%)' }} />
                </div>
                <div>
                  <p className="text-2xl font-semibold font-mono">{uniquePartners.size}</p>
                  <p className="text-xs text-muted-foreground">Partner abbinati</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="shadow-lg border-border">
            <CardContent className="pt-6">
              <p className="text-xs text-muted-foreground mb-2">Oggi confermati</p>
              <p className="text-2xl font-semibold font-mono">{todayRecords.filter(r => r.confirmed).length}</p>
              <p className="text-xs text-muted-foreground mt-1">di {todayRecords.length} registrati</p>
            </CardContent>
          </Card>
        </div>
      </div>

      {displayRecords.length > 0 && (
        <Card className="shadow-lg border-border">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="font-serif tracking-wide text-lg">Risultati Estrazione</CardTitle>
                <CardDescription>{displayRecords.length} documenti estratti - {formatDate(selectedDate)} - {shift}</CardDescription>
              </div>
              {extractedRecords.length > 0 && (
                <Button
                  onClick={confirmAndSave}
                  className="font-medium"
                  style={{ backgroundColor: 'hsl(140, 50%, 30%)', color: 'white' }}
                >
                  <FiSave className="mr-2" size={14} />
                  Conferma e Salva
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent>
            <ScrollArea className="max-h-[400px]">
              <Table>
                <TableHeader>
                  <TableRow className="border-border hover:bg-transparent">
                    <TableHead className="text-xs font-medium text-muted-foreground">Data</TableHead>
                    <TableHead className="text-xs font-medium text-muted-foreground">Giro</TableHead>
                    <TableHead className="text-xs font-medium text-muted-foreground">Mittente</TableHead>
                    <TableHead className="text-xs font-medium text-muted-foreground">Partner</TableHead>
                    <TableHead className="text-xs font-medium text-muted-foreground">N. DDT</TableHead>
                    <TableHead className="text-xs font-medium text-muted-foreground">Stato</TableHead>
                    <TableHead className="text-xs font-medium text-muted-foreground w-20">Azioni</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {displayRecords.map((record, idx) => (
                    <TableRow key={record.id} className={cn('border-border transition-colors', idx % 2 === 0 ? 'bg-card' : 'bg-muted/30')}>
                      <TableCell className="text-sm font-mono">{formatDate(record.data)}</TableCell>
                      <TableCell className="text-sm">
                        <div className="flex items-center gap-1">
                          {record.giro === 'Mattino' ? <FiSun size={12} /> : <FiMoon size={12} />}
                          <span>{record.giro}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        {editingId === record.id ? (
                          <Input
                            value={editValues.mittente}
                            onChange={(e) => setEditValues(prev => ({ ...prev, mittente: e.target.value }))}
                            className="h-7 text-sm bg-input"
                          />
                        ) : (
                          <span className="text-sm">{record.mittente}</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {editingId === record.id ? (
                          <Input
                            value={editValues.partner}
                            onChange={(e) => setEditValues(prev => ({ ...prev, partner: e.target.value }))}
                            className="h-7 text-sm bg-input"
                          />
                        ) : (
                          <span className={cn('text-sm', !record.partner && 'text-muted-foreground italic')}>
                            {record.partner || 'Non abbinato'}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        {editingId === record.id ? (
                          <Input
                            value={editValues.numero_ddt}
                            onChange={(e) => setEditValues(prev => ({ ...prev, numero_ddt: e.target.value }))}
                            className="h-7 text-sm bg-input"
                          />
                        ) : (
                          <span className="text-sm font-mono">{record.numero_ddt}</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <span className={cn('inline-flex px-2 py-0.5 rounded text-xs font-medium border', getStatusBadgeClasses(record.stato))}>
                          {getStatusLabel(record.stato)}
                        </span>
                      </TableCell>
                      <TableCell>
                        {editingId === record.id ? (
                          <div className="flex items-center gap-1">
                            <button onClick={() => saveEdit(record.id)} className="p-1 text-emerald-400 hover:text-emerald-300 transition-colors"><FiCheck size={14} /></button>
                            <button onClick={cancelEdit} className="p-1 text-red-400 hover:text-red-300 transition-colors"><FiX size={14} /></button>
                          </div>
                        ) : (
                          <button onClick={() => startEdit(record)} className="p-1 text-muted-foreground hover:text-foreground transition-colors"><FiEdit3 size={14} /></button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollArea>
          </CardContent>
        </Card>
      )}

      {displayRecords.length === 0 && !processing && (
        <Card className="shadow-lg border-border">
          <CardContent className="py-16 text-center">
            <FiUpload className="mx-auto mb-4 text-muted-foreground" size={48} />
            <h3 className="font-serif text-lg font-medium mb-2">Carica i tuoi DDT per iniziare</h3>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              Seleziona i file PDF delle scansioni DDT, scegli la data e il turno, poi clicca &quot;Elabora DDT&quot; per l&apos;estrazione automatica.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

// ====================== SCREEN 2: REGISTRO DDT ======================
function RegistroDDT({
  ddtRecords,
  sampleData,
}: {
  ddtRecords: DDTRecord[]
  sampleData: boolean
}) {
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [filterPartner, setFilterPartner] = useState('all')
  const [filterMittente, setFilterMittente] = useState('all')
  const [searchDDT, setSearchDDT] = useState('')
  const [sortColumn, setSortColumn] = useState<keyof DDTRecord>('data')
  const [sortDir, setSortDir] = useState<SortDirection>('desc')

  const allRecords = sampleData && ddtRecords.length === 0 ? getSampleRecords() : ddtRecords

  const partners = useMemo(() => [...new Set(allRecords.map(r => r.partner).filter(Boolean))].sort(), [allRecords])
  const mittenti = useMemo(() => [...new Set(allRecords.map(r => r.mittente).filter(Boolean))].sort(), [allRecords])

  const filteredRecords = useMemo(() => {
    let result = [...allRecords]

    if (dateFrom) result = result.filter(r => r.data >= dateFrom)
    if (dateTo) result = result.filter(r => r.data <= dateTo)
    if (filterPartner && filterPartner !== 'all') result = result.filter(r => r.partner === filterPartner)
    if (filterMittente && filterMittente !== 'all') result = result.filter(r => r.mittente === filterMittente)
    if (searchDDT) result = result.filter(r => r.numero_ddt.toLowerCase().includes(searchDDT.toLowerCase()))

    result.sort((a, b) => {
      const aVal = a[sortColumn] ?? ''
      const bVal = b[sortColumn] ?? ''
      const cmp = String(aVal).localeCompare(String(bVal))
      return sortDir === 'asc' ? cmp : -cmp
    })

    return result
  }, [allRecords, dateFrom, dateTo, filterPartner, filterMittente, searchDDT, sortColumn, sortDir])

  const handleSort = useCallback((col: keyof DDTRecord) => {
    if (sortColumn === col) {
      setSortDir(prev => prev === 'asc' ? 'desc' : 'asc')
    } else {
      setSortColumn(col)
      setSortDir('asc')
    }
  }, [sortColumn])

  const clearFilters = useCallback(() => {
    setDateFrom('')
    setDateTo('')
    setFilterPartner('all')
    setFilterMittente('all')
    setSearchDDT('')
  }, [])

  const sortIndicator = (col: keyof DDTRecord) => {
    if (sortColumn !== col) return null
    return sortDir === 'asc' ? <FiChevronRight className="inline rotate-[-90deg]" size={12} /> : <FiChevronRight className="inline rotate-90" size={12} />
  }

  return (
    <div className="space-y-6">
      <Card className="shadow-lg border-border">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="font-serif tracking-wide text-lg">Filtri di Ricerca</CardTitle>
              <CardDescription>Cerca e filtra i DDT registrati</CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="font-mono text-xs">{filteredRecords.length} risultati</Badge>
              <Button variant="ghost" size="sm" onClick={clearFilters} className="text-muted-foreground hover:text-foreground">
                <FiRefreshCw size={14} className="mr-1" /> Reset
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Da data</Label>
              <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="bg-input border-border text-sm" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">A data</Label>
              <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="bg-input border-border text-sm" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Partner</Label>
              <Select value={filterPartner} onValueChange={setFilterPartner}>
                <SelectTrigger className="bg-input border-border text-sm">
                  <SelectValue placeholder="Tutti" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tutti i partner</SelectItem>
                  {partners.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Mittente</Label>
              <Select value={filterMittente} onValueChange={setFilterMittente}>
                <SelectTrigger className="bg-input border-border text-sm">
                  <SelectValue placeholder="Tutti" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tutti i mittenti</SelectItem>
                  {mittenti.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">N. DDT</Label>
              <div className="relative">
                <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={14} />
                <Input
                  placeholder="Cerca DDT..."
                  value={searchDDT}
                  onChange={(e) => setSearchDDT(e.target.value)}
                  className="pl-9 bg-input border-border text-sm"
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="shadow-lg border-border">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="font-serif tracking-wide text-lg">Registro Completo</CardTitle>
            <Button
              variant="outline"
              size="sm"
              onClick={() => downloadCSV(filteredRecords, `registro_ddt_${new Date().toISOString().split('T')[0]}.csv`)}
              disabled={filteredRecords.length === 0}
              className="border-border text-muted-foreground hover:text-foreground"
            >
              <FiDownload size={14} className="mr-1.5" /> Esporta CSV
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {filteredRecords.length > 0 ? (
            <ScrollArea className="max-h-[500px]">
              <Table>
                <TableHeader>
                  <TableRow className="border-border hover:bg-transparent">
                    <TableHead onClick={() => handleSort('data')} className="text-xs font-medium text-muted-foreground cursor-pointer select-none hover:text-foreground transition-colors">
                      Data {sortIndicator('data')}
                    </TableHead>
                    <TableHead onClick={() => handleSort('giro')} className="text-xs font-medium text-muted-foreground cursor-pointer select-none hover:text-foreground transition-colors">
                      Giro {sortIndicator('giro')}
                    </TableHead>
                    <TableHead onClick={() => handleSort('mittente')} className="text-xs font-medium text-muted-foreground cursor-pointer select-none hover:text-foreground transition-colors">
                      Mittente {sortIndicator('mittente')}
                    </TableHead>
                    <TableHead onClick={() => handleSort('partner')} className="text-xs font-medium text-muted-foreground cursor-pointer select-none hover:text-foreground transition-colors">
                      Partner {sortIndicator('partner')}
                    </TableHead>
                    <TableHead onClick={() => handleSort('numero_ddt')} className="text-xs font-medium text-muted-foreground cursor-pointer select-none hover:text-foreground transition-colors">
                      N. DDT {sortIndicator('numero_ddt')}
                    </TableHead>
                    <TableHead onClick={() => handleSort('stato')} className="text-xs font-medium text-muted-foreground cursor-pointer select-none hover:text-foreground transition-colors">
                      Stato {sortIndicator('stato')}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredRecords.map((record, idx) => (
                    <TableRow key={record.id} className={cn('border-border transition-colors', idx % 2 === 0 ? 'bg-card' : 'bg-muted/30')}>
                      <TableCell className="text-sm font-mono">{formatDate(record.data)}</TableCell>
                      <TableCell className="text-sm">
                        <div className="flex items-center gap-1">
                          {record.giro === 'Mattino' ? <FiSun size={12} /> : <FiMoon size={12} />}
                          {record.giro}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">{record.mittente}</TableCell>
                      <TableCell className={cn('text-sm', !record.partner && 'text-muted-foreground italic')}>{record.partner || 'N/D'}</TableCell>
                      <TableCell className="text-sm font-mono">{record.numero_ddt}</TableCell>
                      <TableCell>
                        <span className={cn('inline-flex px-2 py-0.5 rounded text-xs font-medium border', getStatusBadgeClasses(record.stato))}>
                          {getStatusLabel(record.stato)}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollArea>
          ) : (
            <div className="py-16 text-center">
              <FiSearch className="mx-auto mb-4 text-muted-foreground" size={40} />
              <h3 className="font-serif text-lg font-medium mb-2">
                {allRecords.length === 0 ? 'Nessun DDT registrato' : 'Nessun risultato per i filtri selezionati'}
              </h3>
              <p className="text-sm text-muted-foreground">
                {allRecords.length === 0 ? 'I DDT confermati nella sezione Registrazione appariranno qui.' : 'Prova a modificare i filtri per trovare i DDT cercati.'}
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

// ====================== SCREEN 3: FATTURAZIONE ======================
function Fatturazione({
  ddtRecords,
  sampleData,
  activeAgentId,
  setActiveAgentId,
}: {
  ddtRecords: DDTRecord[]
  sampleData: boolean
  activeAgentId: string | null
  setActiveAgentId: (id: string | null) => void
}) {
  const [periodType, setPeriodType] = useState<'month' | 'custom'>('month')
  const [selectedMonth, setSelectedMonth] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [selectedPartner, setSelectedPartner] = useState('all')
  const [processing, setProcessing] = useState(false)
  const [statusMessage, setStatusMessage] = useState<StatusMessage | null>(null)
  const [billingData, setBillingData] = useState<BillingPartner[]>([])
  const [periodo, setPeriodo] = useState('')
  const [totaleStop, setTotaleStop] = useState(0)
  const [totaleDDT, setTotaleDDT] = useState(0)
  const [artifactFiles, setArtifactFiles] = useState<ArtifactFile[]>([])
  const [expandedPartner, setExpandedPartner] = useState<string | null>(null)

  const allRecords = sampleData && ddtRecords.length === 0 ? getSampleRecords() : ddtRecords
  const partners = useMemo(() => [...new Set(allRecords.map(r => r.partner).filter(Boolean))].sort(), [allRecords])

  useEffect(() => {
    if (!selectedMonth) {
      const now = new Date()
      setSelectedMonth(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)
    }
  }, [selectedMonth])

  const getFilteredRecords = useCallback(() => {
    let filtered = [...allRecords].filter(r => r.confirmed || sampleData)

    if (periodType === 'month' && selectedMonth) {
      filtered = filtered.filter(r => r.data.startsWith(selectedMonth))
    } else if (periodType === 'custom') {
      if (dateFrom) filtered = filtered.filter(r => r.data >= dateFrom)
      if (dateTo) filtered = filtered.filter(r => r.data <= dateTo)
    }

    if (selectedPartner && selectedPartner !== 'all') {
      filtered = filtered.filter(r => r.partner === selectedPartner)
    }

    return filtered
  }, [allRecords, periodType, selectedMonth, dateFrom, dateTo, selectedPartner, sampleData])

  const handleGenera = useCallback(async () => {
    const filtered = getFilteredRecords()

    if (filtered.length === 0) {
      setStatusMessage({ type: 'error', message: 'Nessun DDT trovato per il periodo selezionato.' })
      return
    }

    setProcessing(true)
    setActiveAgentId(BILLING_SUMMARY_AGENT_ID)
    setStatusMessage({ type: 'info', message: 'Generazione riepilogo fatturazione in corso...' })

    try {
      const recordsSummary = filtered.map(r => `Mittente: ${r.mittente}, Partner: ${r.partner}, DDT: ${r.numero_ddt}, Data: ${r.data}`).join('\n')
      const periodLabel = periodType === 'month' ? selectedMonth : `${dateFrom} - ${dateTo}`
      const message = `Genera un riepilogo di fatturazione per il periodo ${periodLabel}. Ecco i DDT registrati:\n${recordsSummary}\n\nTotale DDT: ${filtered.length}. Partner selezionato: ${selectedPartner === 'all' ? 'Tutti' : selectedPartner}.`

      const result = await callAIAgent(message, BILLING_SUMMARY_AGENT_ID)

      if (result.success) {
        const agentData = result?.response?.result
        const riepilogo = Array.isArray(agentData?.riepilogo_partner) ? agentData.riepilogo_partner : []
        setBillingData(riepilogo as BillingPartner[])
        setPeriodo(typeof agentData?.periodo === 'string' ? agentData.periodo : periodLabel)
        setTotaleStop(typeof agentData?.totale_generale_stop === 'number' ? agentData.totale_generale_stop : 0)
        setTotaleDDT(typeof agentData?.totale_generale_ddt === 'number' ? agentData.totale_generale_ddt : filtered.length)

        const files = Array.isArray(result?.module_outputs?.artifact_files) ? result.module_outputs.artifact_files : []
        setArtifactFiles(files as ArtifactFile[])

        setStatusMessage({ type: 'success', message: `Riepilogo generato per ${riepilogo.length} partner. ${files.length > 0 ? 'File disponibili per il download.' : ''}` })
      } else {
        setStatusMessage({ type: 'error', message: `Errore: ${result.error ?? 'Errore nella generazione del riepilogo'}` })
      }
    } catch (err) {
      setStatusMessage({ type: 'error', message: `Errore: ${err instanceof Error ? err.message : 'Errore imprevisto'}` })
    } finally {
      setProcessing(false)
      setActiveAgentId(null)
    }
  }, [getFilteredRecords, periodType, selectedMonth, dateFrom, dateTo, selectedPartner, setActiveAgentId])

  const sampleBilling: BillingPartner[] = sampleData && billingData.length === 0 ? [
    {
      partner: 'GLS Italy',
      dettaglio_mittenti: [
        { mittente: 'Trasporti Rossi S.r.l.', numero_stop: 3, totale_ddt: 5, numeri_ddt: ['DDT-2025-001234', 'DDT-2025-001238', 'DDT-2025-001242', 'DDT-2025-001245', 'DDT-2025-001250'] },
        { mittente: 'Fast Cargo S.r.l.', numero_stop: 2, totale_ddt: 3, numeri_ddt: ['DDT-2025-001240', 'DDT-2025-001241', 'DDT-2025-001243'] },
      ],
      totale_stop_partner: 5,
      totale_ddt_partner: 8,
    },
    {
      partner: 'BRT Corriere Espresso',
      dettaglio_mittenti: [
        { mittente: 'Logistica Bianchi', numero_stop: 4, totale_ddt: 6, numeri_ddt: ['DDT-2025-001235', 'DDT-2025-001237', 'DDT-2025-001239', 'DDT-2025-001244', 'DDT-2025-001246', 'DDT-2025-001249'] },
      ],
      totale_stop_partner: 4,
      totale_ddt_partner: 6,
    },
  ] : billingData

  const displayTotaleStop = sampleData && billingData.length === 0 ? 9 : totaleStop
  const displayTotaleDDT = sampleData && billingData.length === 0 ? 14 : totaleDDT

  return (
    <div className="space-y-6">
      <Card className="shadow-lg border-border">
        <CardHeader className="pb-3">
          <CardTitle className="font-serif tracking-wide text-lg">Parametri Fatturazione</CardTitle>
          <CardDescription>Seleziona il periodo e il partner per generare il riepilogo</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Tipo periodo</Label>
              <Select value={periodType} onValueChange={(v) => setPeriodType(v as 'month' | 'custom')}>
                <SelectTrigger className="bg-input border-border text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="month">Mese</SelectItem>
                  <SelectItem value="custom">Personalizzato</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {periodType === 'month' ? (
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Mese</Label>
                <Input type="month" value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)} className="bg-input border-border text-sm" />
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Da data</Label>
                  <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="bg-input border-border text-sm" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">A data</Label>
                  <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="bg-input border-border text-sm" />
                </div>
              </>
            )}

            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Partner</Label>
              <Select value={selectedPartner} onValueChange={setSelectedPartner}>
                <SelectTrigger className="bg-input border-border text-sm">
                  <SelectValue placeholder="Tutti" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tutti i partner</SelectItem>
                  {partners.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <InlineStatus statusMessage={statusMessage} onDismiss={() => setStatusMessage(null)} />

          <Button
            onClick={handleGenera}
            disabled={processing}
            className="w-full sm:w-auto font-medium tracking-wide"
            style={{ backgroundColor: 'hsl(36, 60%, 31%)', color: 'hsl(35, 20%, 95%)' }}
          >
            {processing ? (
              <>
                <FiLoader className="mr-2 animate-spin" size={16} />
                Generazione in corso...
              </>
            ) : (
              <>
                <FiDollarSign className="mr-2" size={16} />
                Genera Riepilogo
              </>
            )}
          </Button>
        </CardContent>
      </Card>

      {sampleBilling.length > 0 && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Card className="shadow-lg border-border">
              <CardContent className="pt-6">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ backgroundColor: 'hsl(36, 60%, 31%, 0.2)' }}>
                    <FiClock size={18} style={{ color: 'hsl(36, 60%, 45%)' }} />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Periodo</p>
                    <p className="text-sm font-medium">{periodo || selectedMonth || 'N/D'}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card className="shadow-lg border-border">
              <CardContent className="pt-6">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ backgroundColor: 'hsl(200, 50%, 20%, 0.3)' }}>
                    <FiTruck size={18} style={{ color: 'hsl(200, 60%, 55%)' }} />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Totale Stop</p>
                    <p className="text-2xl font-semibold font-mono">{displayTotaleStop}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card className="shadow-lg border-border">
              <CardContent className="pt-6">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ backgroundColor: 'hsl(140, 40%, 20%, 0.3)' }}>
                    <FiFileText size={18} style={{ color: 'hsl(140, 50%, 50%)' }} />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Totale DDT</p>
                    <p className="text-2xl font-semibold font-mono">{displayTotaleDDT}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {artifactFiles.length > 0 && (
            <Card className="shadow-lg border-border">
              <CardContent className="pt-6">
                <div className="flex items-center gap-3 mb-3">
                  <FiDownload size={16} className="text-muted-foreground" />
                  <span className="text-sm font-medium">File disponibili per il download</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {artifactFiles.map((file, idx) => (
                    <a
                      key={idx}
                      href={file.file_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-secondary text-sm hover:bg-muted transition-colors border border-border"
                    >
                      <FiFile size={14} />
                      <span>{file.name || `File ${idx + 1}`}</span>
                      <Badge variant="secondary" className="text-xs">{file.format_type || 'file'}</Badge>
                    </a>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          <Card className="shadow-lg border-border">
            <CardHeader className="pb-3">
              <CardTitle className="font-serif tracking-wide text-lg">Riepilogo per Partner</CardTitle>
              <CardDescription>Dettaglio fatturazione con stop e DDT per ciascun partner</CardDescription>
            </CardHeader>
            <CardContent>
              <ScrollArea className="max-h-[500px]">
                <div className="space-y-3">
                  {sampleBilling.map((bp) => (
                    <div key={bp.partner} className="border border-border rounded-lg overflow-hidden">
                      <button
                        onClick={() => setExpandedPartner(expandedPartner === bp.partner ? null : bp.partner)}
                        className="w-full flex items-center justify-between p-4 text-left hover:bg-muted/30 transition-colors"
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold" style={{ backgroundColor: 'hsl(36, 60%, 31%)', color: 'hsl(35, 20%, 95%)' }}>
                            {bp.partner.charAt(0)}
                          </div>
                          <div>
                            <p className="font-medium text-sm">{bp.partner}</p>
                            <p className="text-xs text-muted-foreground">{Array.isArray(bp.dettaglio_mittenti) ? bp.dettaglio_mittenti.length : 0} mittenti</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-4 text-right">
                          <div>
                            <p className="text-sm font-mono font-semibold">{bp.totale_stop_partner ?? 0}</p>
                            <p className="text-xs text-muted-foreground">Stop</p>
                          </div>
                          <div>
                            <p className="text-sm font-mono font-semibold">{bp.totale_ddt_partner ?? 0}</p>
                            <p className="text-xs text-muted-foreground">DDT</p>
                          </div>
                          <FiChevronRight size={16} className={cn('text-muted-foreground transition-transform', expandedPartner === bp.partner && 'rotate-90')} />
                        </div>
                      </button>

                      {expandedPartner === bp.partner && Array.isArray(bp.dettaglio_mittenti) && (
                        <div className="border-t border-border">
                          <Table>
                            <TableHeader>
                              <TableRow className="border-border hover:bg-transparent">
                                <TableHead className="text-xs font-medium text-muted-foreground">Mittente</TableHead>
                                <TableHead className="text-xs font-medium text-muted-foreground text-center">N. Stop</TableHead>
                                <TableHead className="text-xs font-medium text-muted-foreground text-center">N. DDT</TableHead>
                                <TableHead className="text-xs font-medium text-muted-foreground">Numeri DDT</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {bp.dettaglio_mittenti.map((dm, idx) => (
                                <TableRow key={`${dm.mittente}-${idx}`} className={cn('border-border', idx % 2 === 0 ? 'bg-card' : 'bg-muted/20')}>
                                  <TableCell className="text-sm">{dm.mittente ?? 'N/D'}</TableCell>
                                  <TableCell className="text-sm font-mono text-center">{dm.numero_stop ?? 0}</TableCell>
                                  <TableCell className="text-sm font-mono text-center">{dm.totale_ddt ?? 0}</TableCell>
                                  <TableCell className="text-xs text-muted-foreground max-w-[200px]">
                                    <div className="flex flex-wrap gap-1">
                                      {Array.isArray(dm.numeri_ddt) && dm.numeri_ddt.map((n, ni) => (
                                        <Badge key={ni} variant="secondary" className="text-xs font-mono">{n}</Badge>
                                      ))}
                                    </div>
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </CardContent>
          </Card>
        </>
      )}

      {sampleBilling.length === 0 && !processing && (
        <Card className="shadow-lg border-border">
          <CardContent className="py-16 text-center">
            <FiDollarSign className="mx-auto mb-4 text-muted-foreground" size={48} />
            <h3 className="font-serif text-lg font-medium mb-2">Genera il riepilogo di fatturazione</h3>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              Seleziona il periodo e il partner, poi clicca &quot;Genera Riepilogo&quot; per ottenere il dettaglio degli stop e DDT per la fatturazione.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

// ====================== SCREEN 4: GESTIONE CORRISPONDENZE ======================
function GestioneCorrispondenze({
  activeAgentId,
  setActiveAgentId,
}: {
  activeAgentId: string | null
  setActiveAgentId: (id: string | null) => void
}) {
  const { documents, loading, error, fetchDocuments, uploadDocument, removeDocuments } = useRAGKnowledgeBase()
  const [statusMessage, setStatusMessage] = useState<StatusMessage | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [isDragging, setIsDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [initialized, setInitialized] = useState(false)

  useEffect(() => {
    if (!initialized) {
      setInitialized(true)
      fetchDocuments(RAG_ID)
    }
  }, [initialized, fetchDocuments])

  const handleUpload = useCallback(async (files: FileList | File[]) => {
    const fileArray = Array.from(files)
    if (fileArray.length === 0) return

    setUploading(true)
    setStatusMessage({ type: 'info', message: 'Caricamento e addestramento in corso...' })

    let successCount = 0
    let errorMessages: string[] = []

    for (const file of fileArray) {
      const result = await uploadDocument(RAG_ID, file)
      if (result.success) {
        successCount++
      } else {
        errorMessages.push(`${file.name}: ${result.error ?? 'Errore'}`)
      }
    }

    setUploading(false)

    if (successCount > 0 && errorMessages.length === 0) {
      setStatusMessage({ type: 'success', message: `${successCount} file caricati e addestrati con successo.` })
    } else if (successCount > 0) {
      setStatusMessage({ type: 'info', message: `${successCount} caricati. Errori: ${errorMessages.join(', ')}` })
    } else {
      setStatusMessage({ type: 'error', message: `Errore nel caricamento: ${errorMessages.join(', ')}` })
    }
  }, [uploadDocument])

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    if (e.dataTransfer.files.length > 0) {
      handleUpload(e.dataTransfer.files)
    }
  }, [handleUpload])

  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      handleUpload(e.target.files)
    }
    if (e.target) e.target.value = ''
  }, [handleUpload])

  const handleDelete = useCallback(async (fileName: string) => {
    setStatusMessage({ type: 'info', message: `Rimozione di ${fileName}...` })
    const result = await removeDocuments(RAG_ID, [fileName])
    if (result.success) {
      setStatusMessage({ type: 'success', message: `${fileName} rimosso con successo.` })
    } else {
      setStatusMessage({ type: 'error', message: `Errore nella rimozione: ${result.error ?? 'Errore sconosciuto'}` })
    }
  }, [removeDocuments])

  const filteredDocs = useMemo(() => {
    const docs = Array.isArray(documents) ? documents : []
    if (!searchTerm) return docs
    return docs.filter(d => d.fileName.toLowerCase().includes(searchTerm.toLowerCase()))
  }, [documents, searchTerm])

  return (
    <div className="space-y-6">
      <Card className="shadow-lg border-border">
        <CardHeader className="pb-3">
          <CardTitle className="font-serif tracking-wide text-lg">Carica Tabella Corrispondenze</CardTitle>
          <CardDescription>
            Carica i file con le corrispondenze mittente-partner. Formati supportati: PDF, DOCX, TXT.
            Per file Excel/CSV, convertili in uno dei formati supportati prima del caricamento.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div
            onDragOver={(e) => { e.preventDefault(); setIsDragging(true) }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={cn(
              'border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-all duration-200',
              isDragging ? 'border-amber-500 bg-amber-900/10' : 'border-border hover:border-muted-foreground'
            )}
          >
            {uploading ? (
              <>
                <FiLoader className="mx-auto mb-3 text-amber-400 animate-spin" size={32} />
                <p className="text-sm font-medium text-foreground">Caricamento in corso...</p>
              </>
            ) : (
              <>
                <FiDatabase className="mx-auto mb-3 text-muted-foreground" size={32} />
                <p className="text-sm font-medium text-foreground mb-1">
                  Trascina qui i file oppure clicca per selezionare
                </p>
                <p className="text-xs text-muted-foreground">
                  PDF, DOCX, TXT - Tabella corrispondenze mittente/partner
                </p>
              </>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt"
              multiple
              onChange={handleFileSelect}
              className="hidden"
            />
          </div>

          <InlineStatus statusMessage={statusMessage} onDismiss={() => setStatusMessage(null)} />
        </CardContent>
      </Card>

      <Card className="shadow-lg border-border">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="font-serif tracking-wide text-lg">Documenti Knowledge Base</CardTitle>
              <CardDescription>Documenti caricati per l&apos;abbinamento automatico mittente-partner</CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => fetchDocuments(RAG_ID)}
                disabled={loading}
                className="text-muted-foreground hover:text-foreground"
              >
                <FiRefreshCw size={14} className={cn(loading && 'animate-spin')} />
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="relative">
            <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={14} />
            <Input
              placeholder="Cerca documenti..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9 bg-input border-border text-sm"
            />
          </div>

          {loading && !documents ? (
            <div className="space-y-3">
              {[1, 2, 3].map(i => (
                <div key={i} className="flex items-center gap-3 p-3">
                  <Skeleton className="w-8 h-8 rounded" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-3 w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="py-8 text-center">
              <FiAlertCircle className="mx-auto mb-3 text-red-400" size={32} />
              <p className="text-sm text-red-400 mb-2">Errore nel caricamento dei documenti</p>
              <p className="text-xs text-muted-foreground">{error}</p>
              <Button variant="ghost" size="sm" onClick={() => fetchDocuments(RAG_ID)} className="mt-3">
                <FiRefreshCw size={14} className="mr-1" /> Riprova
              </Button>
            </div>
          ) : filteredDocs.length > 0 ? (
            <div className="space-y-2">
              {filteredDocs.map((doc, idx) => (
                <div key={doc.id ?? `${doc.fileName}-${idx}`} className={cn('flex items-center justify-between p-3 rounded-lg transition-colors', idx % 2 === 0 ? 'bg-card' : 'bg-muted/20')}>
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-8 h-8 rounded flex items-center justify-center bg-secondary flex-shrink-0">
                      <FiFile size={14} className="text-muted-foreground" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium truncate">{doc.fileName}</p>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Badge variant="secondary" className="text-xs">{doc.fileType ?? 'file'}</Badge>
                        {doc.status && (
                          <span className={cn(
                            doc.status === 'active' ? 'text-emerald-400' : doc.status === 'processing' ? 'text-amber-400' : 'text-red-400'
                          )}>
                            {doc.status === 'active' ? 'Attivo' : doc.status === 'processing' ? 'In elaborazione' : doc.status === 'failed' ? 'Errore' : doc.status}
                          </span>
                        )}
                        {doc.uploadedAt && <span>{new Date(doc.uploadedAt).toLocaleDateString('it-IT')}</span>}
                      </div>
                    </div>
                  </div>
                  <Dialog>
                    <DialogTrigger asChild>
                      <button className="p-1.5 text-muted-foreground hover:text-red-400 transition-colors flex-shrink-0">
                        <FiTrash2 size={14} />
                      </button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Conferma eliminazione</DialogTitle>
                        <DialogDescription>
                          Sei sicuro di voler rimuovere &quot;{doc.fileName}&quot; dalla knowledge base? L&apos;operazione non e&apos; reversibile.
                        </DialogDescription>
                      </DialogHeader>
                      <div className="flex justify-end gap-2 mt-4">
                        <Button variant="outline" size="sm">Annulla</Button>
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => handleDelete(doc.fileName)}
                        >
                          Elimina
                        </Button>
                      </div>
                    </DialogContent>
                  </Dialog>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-12 text-center">
              <FiDatabase className="mx-auto mb-4 text-muted-foreground" size={40} />
              <h3 className="font-serif text-lg font-medium mb-2">
                {Array.isArray(documents) && documents.length === 0 ? 'Nessun documento caricato' : 'Nessun risultato'}
              </h3>
              <p className="text-sm text-muted-foreground">
                {Array.isArray(documents) && documents.length === 0 ? 'Carica una tabella di corrispondenze per abilitare l\'abbinamento automatico.' : 'Nessun documento corrisponde alla ricerca.'}
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

// ====================== AGENT INFO PANEL ======================
function AgentInfoPanel({ activeAgentId }: { activeAgentId: string | null }) {
  const agents = [
    { id: DDT_EXTRACTION_AGENT_ID, name: 'DDT Extraction Agent', purpose: 'Analisi e estrazione dati da scansioni DDT' },
    { id: BILLING_SUMMARY_AGENT_ID, name: 'Billing Summary Agent', purpose: 'Generazione riepilogo fatturazione per partner' },
    { id: RAG_ID, name: 'Knowledge Base', purpose: 'Tabella corrispondenze mittente-partner' },
  ]

  return (
    <Card className="shadow-lg border-border">
      <CardHeader className="pb-3">
        <CardTitle className="font-serif tracking-wide text-sm">Agenti AI</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-2">
          {agents.map(agent => (
            <div key={agent.id} className="flex items-center gap-2 text-xs">
              <div className={cn(
                'w-2 h-2 rounded-full flex-shrink-0',
                activeAgentId === agent.id ? 'bg-amber-400 animate-pulse' : 'bg-emerald-600'
              )} />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-foreground truncate">{agent.name}</p>
                <p className="text-muted-foreground truncate">{agent.purpose}</p>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

// ====================== MAIN PAGE ======================
export default function Page() {
  const [currentView, setCurrentView] = useState<ViewType>('registrazione')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [shift, setShift] = useState<ShiftType>('Mattino')
  const [sampleData, setSampleData] = useState(false)
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null)
  const [ddtRecords, setDdtRecords] = useState<DDTRecord[]>([])
  const [mounted, setMounted] = useState(false)

  // Load from localStorage on mount
  useEffect(() => {
    setMounted(true)
    try {
      const stored = localStorage.getItem(STORAGE_KEY)
      if (stored) {
        const parsed = JSON.parse(stored)
        if (Array.isArray(parsed)) {
          setDdtRecords(parsed)
        }
      }
    } catch {
      // ignore parse errors
    }
  }, [])

  // Persist to localStorage
  useEffect(() => {
    if (mounted) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(ddtRecords))
      } catch {
        // ignore storage errors
      }
    }
  }, [ddtRecords, mounted])

  // Detect sidebar default based on screen size
  useEffect(() => {
    const checkWidth = () => {
      if (window.innerWidth >= 1024) {
        setSidebarOpen(true)
      }
    }
    checkWidth()
    window.addEventListener('resize', checkWidth)
    return () => window.removeEventListener('resize', checkWidth)
  }, [])

  const getViewTitle = () => {
    switch (currentView) {
      case 'registrazione': return 'Registrazione DDT'
      case 'registro': return 'Registro DDT'
      case 'fatturazione': return 'Fatturazione'
      case 'corrispondenze': return 'Gestione Corrispondenze'
      default: return 'DDT Manager'
    }
  }

  if (!mounted) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="flex items-center gap-3 text-muted-foreground">
          <FiLoader className="animate-spin" size={20} />
          <span className="font-serif tracking-wide">Caricamento DDT Manager...</span>
        </div>
      </div>
    )
  }

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-background text-foreground">
        <div className="flex h-screen overflow-hidden">
          <Sidebar
            currentView={currentView}
            setCurrentView={setCurrentView}
            sidebarOpen={sidebarOpen}
            setSidebarOpen={setSidebarOpen}
            activeAgentId={activeAgentId}
          />

          <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
            <AppHeader
              sidebarOpen={sidebarOpen}
              setSidebarOpen={setSidebarOpen}
              shift={shift}
              setShift={setShift}
              sampleData={sampleData}
              setSampleData={setSampleData}
            />

            <main className="flex-1 overflow-y-auto">
              <div className="p-4 lg:p-6 max-w-7xl mx-auto space-y-6">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-serif text-2xl font-semibold tracking-wide">{getViewTitle()}</h2>
                    <p className="text-sm text-muted-foreground mt-1">
                      {currentView === 'registrazione' && 'Carica e processa i documenti di trasporto giornalieri'}
                      {currentView === 'registro' && 'Consulta e cerca nello storico dei DDT registrati'}
                      {currentView === 'fatturazione' && 'Genera il riepilogo di fatturazione per partner'}
                      {currentView === 'corrispondenze' && 'Gestisci la tabella corrispondenze mittente-partner'}
                    </p>
                  </div>
                </div>

                <Separator className="bg-border" />

                {currentView === 'registrazione' && (
                  <RegistrazioneDDT
                    ddtRecords={ddtRecords}
                    setDdtRecords={setDdtRecords}
                    shift={shift}
                    sampleData={sampleData}
                    activeAgentId={activeAgentId}
                    setActiveAgentId={setActiveAgentId}
                  />
                )}

                {currentView === 'registro' && (
                  <RegistroDDT
                    ddtRecords={ddtRecords}
                    sampleData={sampleData}
                  />
                )}

                {currentView === 'fatturazione' && (
                  <Fatturazione
                    ddtRecords={ddtRecords}
                    sampleData={sampleData}
                    activeAgentId={activeAgentId}
                    setActiveAgentId={setActiveAgentId}
                  />
                )}

                {currentView === 'corrispondenze' && (
                  <GestioneCorrispondenze
                    activeAgentId={activeAgentId}
                    setActiveAgentId={setActiveAgentId}
                  />
                )}

                <AgentInfoPanel activeAgentId={activeAgentId} />
              </div>
            </main>
          </div>
        </div>
      </div>
    </ErrorBoundary>
  )
}
