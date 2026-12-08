import { boardStatus } from '@/utils/statusCalc'
import { useAppliedQuery } from '@/utils/quickAccess'
import { CapacityView } from '@/components/tasks/CapacityView'
import { CancelledTasksView } from '@/components/tasks/CancelledTasksView'
import { CancelTasksModal } from '@/components/tasks/CancelTasksModal'
import type { CapTask } from '@/utils/capacity'
import { entryClientIds } from '@/utils/entryClients'
import { useState, useMemo, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  DndContext, DragEndEvent, DragStartEvent, DragOverlay,
  PointerSensor, useSensor, useSensors,
  useDroppable, useDraggable,
} from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'
import { useAppStore } from '@/store/useAppStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { useToastStore } from '@/stores/useToastStore'
import { Entry, EntryOwner, EntryStatus, Project, Incident, Client, TeamMember } from '@/types'
import EntryModal from '@/components/plan/EntryModal'
import IncidentEntryModal from '@/components/plan/IncidentEntryModal'
import OwnersField from '@/components/plan/OwnersField'
import StatusBadge from '@/components/StatusBadge'
import { SelectionBar } from '@/components/ui/SelectionBar'
import { AvatarStack } from '@/components/ui/AvatarStack'
import { FilterMenu } from '@/components/ui/FilterMenu'
import { ColumnsMenu } from '@/components/ui/ColumnsMenu'
import { SortableHeader } from '@/components/ui/SortableHeader'
import { MultiSelect } from '@/components/ui/MultiSelect'
import { EmptyState as SharedEmptyState } from '@/components/ui/EmptyState'
import { Field, Select } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { SearchInput } from '@/components/ui/SearchInput'
import { SortMenu } from '@/components/ui/SortMenu'
import { useBacklogTasksPref } from '@/stores/useBacklogTasksPref'
import { ViewToggle } from '@/components/ui/ViewToggle'
import { ListIcon, KanbanIcon, CheckCircleIcon, ChatBubbleIcon, LinkIcon, ExternalLinkIcon, UsersGroupIcon, ArchiveIcon } from '@/components/ui/icons'
import { SignalBadges, signalRowTint } from '@/components/ui/SignalBadges'
import { computeEntrySignals } from '@/utils/signals'
import { findGoLiveDate } from '@/utils/projectStats'
import { isEntryMineAs, entryOwnersOf as entryOwners, ownerResolver, MyRole } from '@/utils/involvement'
import { contactsForClients } from '@/utils/contacts'
import { useSort } from '@/hooks/useSort'
import { useColumnVisibility, ColumnDef } from '@/hooks/useColumnVisibility'

// ─── constants ────────────────────────────────────────────────────────────────

const PALETTE = ['#E8590C', '#7443F6', '#0EA5E9', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#06B6D4']

const KANBAN_COLS: { status: EntryStatus; labelKey: string }[] = [
  { status: 'pending',     labelKey: 'entry.pending' },
  { status: 'todo',        labelKey: 'entry.todo' },
  { status: 'in_progress', labelKey: 'entry.in_progress' },
  { status: 'validation',  labelKey: 'entry.validation' },
  { status: 'done',        labelKey: 'entry.done' },
  { status: 'blocked',     labelKey: 'entry.blocked' },
]

const COL_STYLE: Record<string, { header: string; bg: string }> = {
  pending:     { header: 'var(--text-secondary)', bg: 'var(--surface-subtle)' },
  todo:        { header: 'var(--text-secondary)', bg: 'var(--surface-subtle)' },
  in_progress: { header: 'var(--text-primary)',   bg: 'var(--surface-subtle)' },
  validation:  { header: 'var(--text-secondary)', bg: 'var(--surface-subtle)' },
  done:        { header: 'var(--text-tertiary)',  bg: 'var(--surface-subtle)' },
  blocked:     { header: 'var(--color-danger-text)', bg: 'var(--surface-subtle)' },
}

const COLUMNS: ColumnDef[] = [
  { key: 'name', label: 'Nome', locked: true },
  { key: 'scope', label: 'Origem' },
  { key: 'owners', label: 'Responsáveis' },
  { key: 'status', label: 'Status' },
  { key: 'date', label: 'Previsto' },
  { key: 'actual', label: 'Duração real' },
  { key: 'signal', label: 'Sinal' },
]

// ─── types ────────────────────────────────────────────────────────────────────

type GlobalCard = Entry & {
  _scopeType: 'project' | 'incident' | 'standalone'
  _scopeId: string
  _scopeName: string
  _scopeColor: string
  _phaseId?: string
  _clientIds: string[]
}

// ─── helpers ──────────────────────────────────────────────────────────────────

function projectColor(project: Project, index: number): string {
  return (project as any).color ?? PALETTE[index % PALETTE.length]
}

function fmtDate(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

function scopeLabel(card: GlobalCard): string {
  if (card._scopeType === 'standalone') return card._scopeName || 'Tarefa solta'
  return card._scopeName
}

function isCardOverdue(card: GlobalCard): boolean {
  const today = new Date().toISOString().split('T')[0]
  const endDate = card.type === 'task' ? card.plannedEnd : card.plannedDate
  return !!endDate && endDate < today && card.status !== 'done'
}

function buildCards(projects: Project[], incidents: Incident[], standaloneTasks: Entry[], clients: Client[], includeBacklogProjects: boolean): GlobalCard[] {
  const cards: GlobalCard[] = []
  for (let i = 0; i < projects.length; i++) {
    const proj = projects[i]
    if (proj.archived) continue
    // Projeto em Backlog ainda não começou: as tarefas dele só entram se o usuário pedir.
    if (proj.status === 'backlog' && !includeBacklogProjects) continue
    const color = projectColor(proj, i)
    for (const ph of proj.phases) {
      for (const entry of ph.entries) {
        // show in /tasks if it has owners (regardless of hiddenFromPlan)
        const owners = entryOwners(entry)
        if ((entry.type === 'task' || entry.type === 'meeting') && owners.length > 0) {
          cards.push({ ...entry, _scopeType: 'project', _scopeId: proj.id, _scopeName: proj.name, _scopeColor: color, _phaseId: ph.id, _clientIds: proj.clientIds })
        }
        for (const sub of entry.subtasks) {
          const subOwners = entryOwners(sub)
          if ((sub.type === 'task' || sub.type === 'meeting') && subOwners.length > 0) {
            cards.push({ ...sub, _scopeType: 'project', _scopeId: proj.id, _scopeName: proj.name, _scopeColor: color, _phaseId: ph.id, _clientIds: proj.clientIds })
          }
        }
      }
    }
  }
  for (let i = 0; i < incidents.length; i++) {
    const inc = incidents[i]
    const color = PALETTE[(projects.length + i) % PALETTE.length]
    for (const entry of inc.entries) {
      const owners = entryOwners(entry)
      if ((entry.type === 'task' || entry.type === 'meeting') && owners.length > 0) {
        cards.push({ ...entry, _scopeType: 'incident', _scopeId: inc.id, _scopeName: inc.title, _scopeColor: color, _clientIds: inc.clientIds })
      }
    }
  }
  for (let i = 0; i < standaloneTasks.length; i++) {
    const entry = standaloneTasks[i]
    const owners = entryOwners(entry)
    if (owners.length === 0) continue
    const clientIds = entryClientIds(entry).filter((id) => clients.some((c) => c.id === id))
    const clientName = clientIds.map((id) => clients.find((c) => c.id === id)?.name).filter(Boolean).join(', ')
    const color = PALETTE[(projects.length + incidents.length + i) % PALETTE.length]
    cards.push({ ...entry, _scopeType: 'standalone', _scopeId: entry.id, _scopeName: clientName, _scopeColor: color, _clientIds: clientIds })
  }
  return cards
}

// ─── TaskCard ─────────────────────────────────────────────────────────────────

function TaskCard({ card, onClick, ghost = false }: {
  card: GlobalCard
  onClick?: () => void
  ghost?: boolean
}) {
  const { t } = useTranslation()
  const today = new Date().toISOString().split('T')[0]
  const endDate = card.type === 'task' ? card.plannedEnd : card.plannedDate
  const isOverdue = endDate && endDate < today && card.status !== 'done'
  const hasLinks = card.links.length > 0
  const hasComments = card.comments.length > 0

  return (
    <div
      onClick={onClick}
      style={{
        background: 'var(--surface-card)',
        borderRadius: 'var(--radius-xl)',
        padding: 12,
        boxShadow: ghost ? '0 4px 16px rgba(0,0,0,0.14)' : undefined,
        cursor: ghost ? 'grabbing' : 'pointer',
        opacity: ghost ? 0.95 : 1,
        userSelect: 'none',
      }}
    >
      {/* Project badge + indicators */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
        <span style={{ flex: 1, fontSize: 11.5, color: 'var(--text-tertiary)', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {scopeLabel(card)}
        </span>
        <SignalBadges entry={card} today={today} size="xs" className="shrink-0" />
        {hasComments && (
          <span style={{ display: 'flex', alignItems: 'center', gap: 2, fontSize: 11.5, color: 'var(--text-disabled)' }}>
            <ChatBubbleIcon className="w-3 h-3" />{card.comments.length}
          </span>
        )}
        {hasLinks && (
          <span style={{ display: 'flex', alignItems: 'center', gap: 2, fontSize: 11.5, color: 'var(--text-disabled)' }}>
            <LinkIcon className="w-3 h-3" />{card.links.length}
          </span>
        )}
        {card.riskFlag !== 'none' && (
          <span style={{
            display: 'inline-block', width: 7, height: 7, borderRadius: 1, flexShrink: 0,
            background: card.riskFlag === 'critical' ? 'var(--color-danger-text)' : 'var(--color-warning-text)',
          }} />
        )}
      </div>

      {/* Name */}
      <p style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)', lineHeight: 1.4, marginBottom: 6, overflowWrap: 'anywhere' }}>
        {card.name}
      </p>

      {/* Footer: owner avatars + hidden badge + date */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <AvatarStack people={entryOwners(card)} size={22} />
          {card.hiddenFromPlan && (
            <span style={{ fontSize: 11.5, padding: '1px 5px', borderRadius: 'var(--radius-pill)', background: 'var(--surface-subtle)', color: 'var(--text-disabled)', border: '0.5px solid var(--border-default)', whiteSpace: 'nowrap' }}>
              {t('entry.hiddenBadge')}
            </span>
          )}
        </div>
        {endDate && (
          <span style={{ fontSize: 11.5, color: isOverdue ? 'var(--color-danger-text)' : 'var(--text-tertiary)', flexShrink: 0 }}>
            {fmtDate(endDate)}
          </span>
        )}
      </div>
    </div>
  )
}

// ─── DraggableCard ────────────────────────────────────────────────────────────

function DraggableCard({ card, onEdit }: { card: GlobalCard; onEdit: (c: GlobalCard) => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: card.id })
  const style = transform ? { transform: CSS.Translate.toString(transform) } : undefined
  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      data-board-card
      className={`cursor-grab active:cursor-grabbing touch-none ${isDragging ? 'opacity-30' : ''}`}
    >
      <TaskCard card={card} onClick={isDragging ? undefined : () => onEdit(card)} />
    </div>
  )
}

// ─── KanbanColumn ─────────────────────────────────────────────────────────────

function KanbanColumn({ status, labelKey, cards, onEdit, onAdd }: {
  status: EntryStatus
  labelKey: string
  cards: GlobalCard[]
  onEdit: (c: GlobalCard) => void
  /** Duplo clique na raia (fora dos cards) cria uma tarefa já neste status. */
  onAdd: (status: EntryStatus) => void
}) {
  const { t } = useTranslation()
  const { setNodeRef, isOver } = useDroppable({ id: status })
  const style = COL_STYLE[status]

  return (
    <div
      onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest('[data-board-card], button, a, input, select, textarea')) onAdd(status) }}
      title={t('plan.dblClickToAdd')}
      style={{
        display: 'flex', flexDirection: 'column', minHeight: '60vh', minWidth: 0, userSelect: 'none',
        background: style.bg, borderRadius: 'var(--radius-lg)',
        outline: isOver ? `2px solid ${style.header}` : '2px solid transparent',
        transition: 'outline 0.1s',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 12px 8px' }}>
        <span style={{ fontSize: 11.5, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: style.header }}>
          {t(labelKey as any)}
        </span>
        <span style={{ minWidth: 20, height: 20, borderRadius: 'var(--radius-pill)', background: 'var(--surface-card)', color: style.header, fontSize: 11.5, fontWeight: 600, padding: '0 6px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {cards.length}
        </span>
      </div>
      <div ref={setNodeRef} style={{ flex: 1, padding: '0 12px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {cards.map(card => (
          <DraggableCard key={card.id} card={card} onEdit={onEdit} />
        ))}
        {cards.length === 0 && (
          <span style={{ fontSize: 11.5, color: 'var(--text-disabled)', textAlign: 'center', padding: '16px 4px' }}>{t('plan.dblClickToAdd')}</span>
        )}
      </div>
    </div>
  )
}

// ─── TasksPage ────────────────────────────────────────────────────────────────

const FILTERS_KEY = 'pb-tasks-filters'
interface SavedFilters { filterScope: string[]; filterMember: string[]; filterStatus: string[]; filterClientId: string[]; onlyOverdue: boolean; mineRole: MyRole | 'all' }
/** Filtros da última visita; qualquer coisa fora do formato esperado volta ao padrão (sem filtro). */
function loadSavedFilters(): SavedFilters {
  const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  try {
    const r = JSON.parse(localStorage.getItem(FILTERS_KEY) ?? '{}') as Record<string, unknown>
    return {
      filterScope: strings(r.filterScope), filterMember: strings(r.filterMember), filterStatus: strings(r.filterStatus), filterClientId: strings(r.filterClientId),
      onlyOverdue: r.onlyOverdue === true,
      mineRole: r.mineRole === 'executor' || r.mineRole === 'validator' || r.mineRole === 'both' ? r.mineRole : 'all',
    }
  } catch {
    return { filterScope: [], filterMember: [], filterStatus: [], filterClientId: [], onlyOverdue: false, mineRole: 'all' }
  }
}

export default function TasksPage() {
  const { t } = useTranslation()
  const {
    projects, incidents, updateEntryStatus, updateIncidentEntryStatus,
    updateEntry, updateIncidentEntry, teamDirectory, contacts, clients,
    standaloneTasks, updateStandaloneTask, updateStandaloneTaskStatus,
    changeEntryDate, changeIncidentEntryDate, changeStandaloneTaskDate,
    addStandaloneTask, moveEntryToPhase, cancelledTasks, cancelTasks,
  } = useAppStore()
  const { user, profile } = useAuthStore()
  const { addToast } = useToastStore()

  // OwnersField expects TeamMember[] — map the global registered-user directory into that shape
  const directoryAsTeam: TeamMember[] = useMemo(
    () => teamDirectory.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name ?? p.email ?? '', role: '', email: p.email ?? undefined, userId: p.id })),
    [teamDirectory],
  )

  const [view, setView] = useState<'kanban' | 'table' | 'capacity' | 'cancelled'>(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('view')
    if (fromUrl === 'kanban' || fromUrl === 'table' || fromUrl === 'capacity' || fromUrl === 'cancelled') return fromUrl
    // Canceladas não é uma visão para "ficar": quem volta ao app cai de novo no trabalho do dia a dia.
    const saved = localStorage.getItem('pb-tasks-view')
    return saved === 'table' || saved === 'capacity' ? saved : 'kanban'
  })
  // Os filtros sobrevivem ao recarregar a página (a busca por texto não: é passageira).
  const [saved] = useState(loadSavedFilters)
  const [search, setSearch] = useState('')
  const [filterScope, setFilterScope] = useState<string[]>(saved.filterScope)
  const [filterMember, setFilterMember] = useState<string[]>(saved.filterMember)
  const [filterStatus, setFilterStatus] = useState<string[]>(saved.filterStatus)
  const [filterClientId, setFilterClientId] = useState<string[]>(saved.filterClientId)
  const [onlyOverdue, setOnlyOverdue] = useState(saved.onlyOverdue)
  // Minhas tarefas: em qual papel eu apareço (executor, validador ou qualquer um dos dois).
  const [mineRole, setMineRole] = useState<MyRole | 'all'>(saved.mineRole)
  useEffect(() => {
    try { localStorage.setItem(FILTERS_KEY, JSON.stringify({ filterScope, filterMember, filterStatus, filterClientId, onlyOverdue, mineRole })) } catch { /* sem armazenamento: segue sem lembrar */ }
  }, [filterScope, filterMember, filterStatus, filterClientId, onlyOverdue, mineRole])
  useAppliedQuery((q) => { if (q.get('mine') === '1') setMineRole('both'); if (q.get('overdue') === '1') setOnlyOverdue(true) }, { watchView: false })
  const [activeId, setActiveId] = useState<string | null>(null)
  const [newTaskOpen, setNewTaskOpen] = useState(false)
  /** Raia onde o duplo clique aconteceu: a tarefa nova já nasce nesse status. */
  const [newTaskStatus, setNewTaskStatus] = useState<EntryStatus | undefined>(undefined)
  const [editCard, setEditCard] = useState<GlobalCard | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkOwnersOpen, setBulkOwnersOpen] = useState(false)
  const [bulkOwners, setBulkOwners] = useState<EntryOwner[]>([])
  const [bulkCancelOpen, setBulkCancelOpen] = useState(false)

  // ── Tracking table: grouping + inline edit (table view only) ─────────────
  const [groupBy, setGroupBy] = useState<'responsible' | 'origin' | 'none'>('responsible')
  const [responsibleRole, setResponsibleRole] = useState<'executor' | 'validator' | 'both'>('executor')
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set())
  const [editingCell, setEditingCell] = useState<{ id: string; field: 'name' | 'planned' | 'actual' | 'origin' } | null>(null)
  const [quickCreateName, setQuickCreateName] = useState('')
  const [dateSortMode, setDateSortMode] = useState<'none' | 'task' | 'parent'>('none')

  useEffect(() => { if (view !== 'cancelled') localStorage.setItem('pb-tasks-view', view) }, [view])

  const [searchParams, setSearchParams] = useSearchParams()
  // Tira só o parâmetro já usado (o ?view= continua, para o atalho da barra saber em que visão você está).
  const dropParam = (key: string) => { const n = new URLSearchParams(searchParams); n.delete(key); setSearchParams(n, { replace: true }) }
  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setNewTaskOpen(true)
      dropParam('new')
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, setSearchParams])

  // ?view=kanban|table|capacity (atalhos da barra superior) escolhe a visão; mudar de visão atualiza o endereço.
  useEffect(() => {
    const v = searchParams.get('view')
    if ((v === 'kanban' || v === 'table' || v === 'capacity' || v === 'cancelled') && v !== view) setView(v)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])
  useEffect(() => {
    if (searchParams.get('view') === view) return
    const n = new URLSearchParams(searchParams); n.set('view', view); setSearchParams(n, { replace: true })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  )

  const showBacklogProjectTasks = useBacklogTasksPref((s) => s.showBacklogProjectTasks)
  const setShowBacklogProjectTasks = useBacklogTasksPref((s) => s.setShowBacklogProjectTasks)
  const allCards = useMemo(
    () => buildCards(projects, incidents, standaloneTasks, clients, showBacklogProjectTasks),
    [projects, incidents, standaloneTasks, clients, showBacklogProjectTasks],
  )

  // Deep link from a copied task link (?entry=<id>) — wait for allCards to be
  // populated before clearing the param, so a link opened cold (before data
  // finishes loading) doesn't get wiped before it has a chance to resolve.
  useEffect(() => {
    const entryId = searchParams.get('entry')
    if (!entryId) return
    const card = allCards.find((c) => c.id === entryId)
    if (card) {
      setEditCard(card)
      dropParam('entry')
    }
  }, [searchParams, setSearchParams, allCards])

  // Selected cards can span different projects/incidents — union their clients
  // so the bulk owner picker's "Contato" tab covers everyone relevant.
  const bulkOwnerContacts = useMemo(() => {
    const clientIds = new Set<string>()
    for (const card of allCards) {
      if (!selected.has(card.id)) continue
      if (card._scopeType === 'project') {
        const project = projects.find((p) => p.id === card._scopeId)
        project?.clientIds.forEach((id) => clientIds.add(id))
      } else if (card._scopeType === 'incident') {
        const incident = incidents.find((i) => i.id === card._scopeId)
        incident?.clientIds.forEach((id) => clientIds.add(id))
      } else {
        entryClientIds(card).forEach((id) => clientIds.add(id))
      }
    }
    return clientIds.size > 0 ? contactsForClients(contacts, [...clientIds]) : []
  }, [allCards, selected, projects, incidents, contacts])

  // A mesma pessoa gravada como usuário e como nome solto é uma só (ver ownerResolver).
  const { keyOf: ownerKey, userIdOf } = useMemo(() => ownerResolver(teamDirectory), [teamDirectory])

  // Options come from owners actually assigned on cards (project + incident +
  // standalone) — a project's own team roster misses incident/standalone owners.
  const allMemberOptions = useMemo(() => {
    const seen = new Map<string, string>()
    for (const c of allCards) {
      for (const o of entryOwners(c)) {
        const key = ownerKey(o)
        // com o usuário cadastrado, o nome mostrado é o do cadastro
        const profile = key.startsWith('member:') ? teamDirectory.find((p) => p.id === key.slice(7)) : undefined
        seen.set(key, profile?.name ?? o.name)
      }
    }
    return [...seen.entries()].map(([id, name]) => ({ id, label: name })).sort((a, b) => a.label.localeCompare(b.label))
  }, [allCards, ownerKey, teamDirectory])

  const filteredCards = useMemo(() => {
    return allCards.filter(c => {
      if (mineRole !== 'all' && !isEntryMineAs(c, user?.id, mineRole)) return false
      if (onlyOverdue && !isCardOverdue(c)) return false
      if (search.trim() && !c.name.toLowerCase().includes(search.trim().toLowerCase())) return false
      if (filterScope.length > 0 && !filterScope.includes(c._scopeId)) return false
      if (filterClientId.length > 0 && !filterClientId.some((id) => c._clientIds.includes(id))) return false
      if (filterMember.length > 0) {
        const owners = entryOwners(c)
        if (!owners.some(o => filterMember.includes(ownerKey(o)))) return false
      }
      if (filterStatus.length > 0 && !filterStatus.includes(c.status)) return false
      return true
    })
  }, [allCards, mineRole, onlyOverdue, user?.id, search, filterScope, filterClientId, filterMember, filterStatus, ownerKey])

  const { sortField, sortDir, toggleSort, sortItems } = useSort<GlobalCard>({
    name: (c) => c.name,
    scope: (c) => scopeLabel(c),
    owners: (c) => entryOwners(c).map((o) => o.name).join(', '),
    status: (c) => c.status,
    date: (c) => (c.type === 'task' ? c.plannedEnd : c.plannedDate) ?? '',
  }, 'name')
  const { isVisible, toggle: toggleColumn } = useColumnVisibility('tasks.columns', COLUMNS)
  const sortedCards = sortItems(filteredCards)

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  function applyBulkStatus(status: EntryStatus) {
    for (const id of selected) {
      const card = allCards.find(c => c.id === id)
      if (!card) continue
      if (card._scopeType === 'incident') updateIncidentEntryStatus(card._scopeId, id, status)
      else if (card._scopeType === 'standalone') updateStandaloneTaskStatus(id, status)
      else updateEntryStatus(card._scopeId, id, status)
    }
    setSelected(new Set())
  }

  function applyBulkCancel(reason: string, note: string) {
    const ids = [...selected]
    const done = cancelTasks(ids, reason, note)
    setSelected(new Set())
    setBulkCancelOpen(false)
    addToast(done === 1 ? 'Tarefa cancelada. Ela está na aba Canceladas.' : `${done} tarefas canceladas. Elas estão na aba Canceladas.`, 'success')
    if (done < ids.length) addToast(`${ids.length - done} subtarefa(s) não foram canceladas: cancele a tarefa principal.`, 'info')
  }

  // Canceladas: a mesma busca da página vale aqui.
  const cancelledFiltered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return q ? cancelledTasks.filter((c) => c.entry.name.toLowerCase().includes(q) || (c.entry.description ?? '').toLowerCase().includes(q)) : cancelledTasks
  }, [cancelledTasks, search])

  function applyBulkOwners() {
    for (const id of selected) {
      const card = allCards.find(c => c.id === id)
      if (!card) continue
      const patch = { owners: bulkOwners, responsible: bulkOwners[0]?.name ?? '' }
      if (card._scopeType === 'incident') updateIncidentEntry(card._scopeId, id, patch)
      else if (card._scopeType === 'standalone') updateStandaloneTask(id, patch)
      else updateEntry(card._scopeId, id, patch)
    }
    setSelected(new Set())
    setBulkOwnersOpen(false)
  }

  const activeCard = activeId ? allCards.find(c => c.id === activeId) : null
  const validStatuses = new Set(KANBAN_COLS.map(c => c.status))

  function handleDragStart(e: DragStartEvent) {
    setActiveId(String(e.active.id))
  }

  function handleDragEnd(e: DragEndEvent) {
    setActiveId(null)
    const { active, over } = e
    if (!over) return
    const newStatus = String(over.id) as EntryStatus
    if (!validStatuses.has(newStatus)) return
    const card = allCards.find(c => c.id === active.id)
    if (card && card.status !== newStatus) {
      if (card._scopeType === 'incident') {
        updateIncidentEntryStatus(card._scopeId, String(active.id), newStatus)
      } else if (card._scopeType === 'standalone') {
        updateStandaloneTaskStatus(String(active.id), newStatus)
      } else {
        updateEntryStatus(card._scopeId, String(active.id), newStatus)
      }
    }
  }

  // ── Per-scope dispatch — same store actions Plano/Kanban/Incident already
  // use, so cascade, critical-path and status-transition tracking (§Fundação)
  // all fire identically regardless of which screen triggered the edit. ──────
  function patchCard(card: GlobalCard, patch: Partial<Entry>) {
    if (card._scopeType === 'incident') updateIncidentEntry(card._scopeId, card.id, patch)
    else if (card._scopeType === 'standalone') updateStandaloneTask(card.id, patch)
    else updateEntry(card._scopeId, card.id, patch)
  }
  function setCardStatus(card: GlobalCard, status: EntryStatus) {
    if (card._scopeType === 'incident') updateIncidentEntryStatus(card._scopeId, card.id, status)
    else if (card._scopeType === 'standalone') updateStandaloneTaskStatus(card.id, status)
    else updateEntryStatus(card._scopeId, card.id, status)
  }
  function changeCardDate(card: GlobalCard, field: 'plannedEnd' | 'actualStart' | 'actualEnd', value: string) {
    if (card._scopeType === 'project') {
      // Editing a project task's date from here cascades exactly like the
      // Plano tab (same action) — but /tasks is usually filtered, so warn
      // when the cascade touched sibling tasks the user can't see right now.
      const before = new Map(
        (projects.find((p) => p.id === card._scopeId)?.phases ?? [])
          .flatMap((ph) => ph.entries.flatMap((e) => [e, ...e.subtasks]))
          .map((e) => [e.id, `${e.plannedStart ?? ''}|${e.plannedEnd ?? ''}`]),
      )
      changeEntryDate(card._scopeId, card.id, field, value)
      const after = projects.find((p) => p.id === card._scopeId)
      if (after) {
        const visibleIds = new Set(filteredCards.map((c) => c.id))
        let affected = 0
        for (const ph of after.phases) {
          for (const e of [...ph.entries, ...ph.entries.flatMap((en) => en.subtasks)]) {
            if (e.id === card.id) continue
            const prevKey = before.get(e.id)
            const newKey = `${e.plannedStart ?? ''}|${e.plannedEnd ?? ''}`
            if (prevKey !== undefined && prevKey !== newKey && !visibleIds.has(e.id)) affected++
          }
        }
        if (affected > 0) addToast(`${affected} outra${affected > 1 ? 's' : ''} tarefa${affected > 1 ? 's' : ''} do projeto foi${affected > 1 ? 'ram' : ''} reagendada${affected > 1 ? 's' : ''} por causa dessa mudança.`, 'info')
      }
    } else if (card._scopeType === 'incident') {
      changeIncidentEntryDate(card._scopeId, card.id, field, value)
    } else {
      changeStandaloneTaskDate(card.id, field, value)
    }
  }

  function toggleGroup(key: string) {
    setCollapsedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key); else next.add(key)
      return next
    })
  }

  function handleQuickCreate() {
    const name = quickCreateName.trim()
    if (!name || !user) return
    const creatorOwner: EntryOwner = {
      id: crypto.randomUUID(), type: 'member', memberId: user.id,
      name: profile?.name ?? profile?.email ?? 'Você', kind: 'executor',
    }
    addStandaloneTask({
      type: 'task', name, responsible: creatorOwner.name, dependsOn: [],
      status: 'pending', riskFlag: 'none', order: 0, owners: [creatorOwner],
    })
    setQuickCreateName('')
  }

  const today = new Date().toISOString().split('T')[0]
  const STATUS_OPTIONS = KANBAN_COLS.map((c) => ({ value: c.status, label: t(c.labelKey as any) }))

  function contactsForCard(card: GlobalCard) {
    return card._clientIds.length > 0 ? contactsForClients(contacts, card._clientIds) : []
  }

  type TaskGroup = { key: string; label: string; cards: GlobalCard[] }

  // ── Sort by date (task's own vs. the parent project's go-live / incident's
  // deadline) — a second, independent axis from groupBy, applied both here
  // (table) and in the Kanban column lists below. Standalone tasks have no
  // "parent" date, so they always sink to the undated bucket in that mode. ──
  function cardSortDate(card: GlobalCard, mode: 'task' | 'parent'): string | undefined {
    if (mode === 'task') return card.type === 'task' ? card.plannedEnd : card.plannedDate
    if (card._scopeType === 'project') {
      const project = projects.find((p) => p.id === card._scopeId)
      return project ? findGoLiveDate(project) : undefined
    }
    if (card._scopeType === 'incident') {
      return incidents.find((i) => i.id === card._scopeId)?.deadline
    }
    return undefined
  }

  function applyDateOrder(cards: GlobalCard[]): GlobalCard[] {
    return [...cards].sort((a, b) => {
      const aDone = a.status === 'done', bDone = b.status === 'done'
      if (aDone !== bDone) return aDone ? 1 : -1
      const da = cardSortDate(a, dateSortMode as 'task' | 'parent')
      const db = cardSortDate(b, dateSortMode as 'task' | 'parent')
      if (!da && !db) return a.name.localeCompare(b.name)
      if (!da) return 1
      if (!db) return -1
      return da < db ? -1 : da > db ? 1 : 0
    })
  }

  function withinGroupOrder(cards: GlobalCard[]): GlobalCard[] {
    if (dateSortMode !== 'none') return applyDateOrder(cards)
    return [...cards].sort((a, b) => {
      const aDone = a.status === 'done', bDone = b.status === 'done'
      if (aDone !== bDone) return aDone ? 1 : -1
      const aProblem = computeEntrySignals(a, today).length > 0
      const bProblem = computeEntrySignals(b, today).length > 0
      if (aProblem !== bProblem) return aProblem ? -1 : 1
      return a.name.localeCompare(b.name)
    })
  }

  const taskGroups: TaskGroup[] = useMemo(() => {
    if (groupBy === 'none') {
      return [{ key: 'all', label: '', cards: dateSortMode !== 'none' ? applyDateOrder(sortedCards) : sortedCards }]
    }

    if (groupBy === 'origin') {
      const map = new Map<string, TaskGroup>()
      for (const c of filteredCards) {
        if (!map.has(c._scopeId)) map.set(c._scopeId, { key: c._scopeId, label: scopeLabel(c), cards: [] })
        map.get(c._scopeId)!.cards.push(c)
      }
      return [...map.values()]
        .map((g) => ({ ...g, cards: withinGroupOrder(g.cards) }))
        .sort((a, b) => a.label.localeCompare(b.label))
    }

    // groupBy === 'responsible' — a card can land in more than one group when
    // responsibleRole is 'both' and it has both an executor and a validator.
    const NONE_KEY = '__none__'
    const map = new Map<string, TaskGroup>()
    for (const c of filteredCards) {
      const owners = entryOwners(c)
      const roles = responsibleRole === 'both'
        ? owners.filter((o) => o.kind === 'executor' || o.kind === 'validator')
        : owners.filter((o) => o.kind === responsibleRole)
      if (roles.length === 0) {
        if (!map.has(NONE_KEY)) map.set(NONE_KEY, { key: NONE_KEY, label: 'Sem responsável', cards: [] })
        map.get(NONE_KEY)!.cards.push(c)
        continue
      }
      for (const o of roles) {
        const key = ownerKey(o)
        if (!map.has(key)) map.set(key, { key, label: teamDirectory.find((p) => key === `member:${p.id}`)?.name ?? o.name, cards: [] })
        map.get(key)!.cards.push(c)
      }
    }
    const result = [...map.values()].map((g) => ({ ...g, cards: withinGroupOrder(g.cards) }))
    result.sort((a, b) => {
      if (a.key === NONE_KEY) return 1
      if (b.key === NONE_KEY) return -1
      const aActive = a.cards.filter((c) => c.status !== 'done').length
      const bActive = b.cards.filter((c) => c.status !== 'done').length
      return bActive - aActive
    })
    return result
  }, [groupBy, responsibleRole, filteredCards, sortedCards, today, dateSortMode, projects, incidents, ownerKey])

  // Visão "Carga": cada tarefa ativa vira um item mínimo (executor, validadores, datas) e a análise de capacidade
  // (utils/capacity.ts) calcula pessoa a pessoa. Respeita os mesmos filtros da tabela.
  const activeUserIds = useMemo(() => new Set(teamDirectory.filter((p) => p.active).map((p) => p.id)), [teamDirectory])
  const capacityTasks: CapTask[] = useMemo(() => filteredCards.map((c) => {
    const owners = entryOwners(c)
    // Linhas antigas, de antes de Executor/Validador existirem, não têm `kind`: o único responsável é o executor.
    const executor = owners.find((o) => o.kind === 'executor') ?? (owners.every((o) => !o.kind) ? owners[0] : undefined)
    // Capacidade é do time: só conta quem é usuário ativo do Open. Contato do cliente (stakeholder) e nome em texto
    // livre não são capacidade; a tarefa deles cai em "Sem responsável do time".
    const isUser = (o?: EntryOwner) => { const id = o && userIdOf(o); return !!id && activeUserIds.has(id) }
    return {
      id: c.id, type: c.type, status: c.status,
      start: c.type === 'task' ? c.plannedStart : c.plannedDate,
      end: c.type === 'task' ? c.plannedEnd : c.plannedDate,
      executorKey: isUser(executor) ? ownerKey(executor!) : undefined,
      executorName: isUser(executor) ? executor!.name : undefined,
      validatorKeys: owners.filter((o) => o.kind === 'validator' && isUser(o)).map(ownerKey),
    }
  }), [filteredCards, activeUserIds, ownerKey, userIdOf])

  // ── One row of the tracking table — inline-editable per §4 of the proposal.
  // Nome/Previsto/Duração real are simple controlled-on-blur inputs gated by
  // `editingCell` (only one open at a time); Responsável/Status reuse
  // OwnersField/StatusBadge, which already manage their own popover. ────────
  function TaskRow({ card }: { card: GlobalCard }) {
    const endDate = card.type === 'task' ? card.plannedEnd : card.plannedDate
    const isEditableType = card.type === 'task'
    const phaseName = card._scopeType === 'project'
      ? projects.find((p) => p.id === card._scopeId)?.phases.find((ph) => ph.id === card._phaseId)?.name
      : undefined
    const originLabel = phaseName ? `${scopeLabel(card)} · ${phaseName}` : (scopeLabel(card) || (card._scopeType === 'standalone' ? 'Sem cliente' : ''))
    return (
      <tr className="transition-colors group" style={{ background: signalRowTint(card, today) }}>
        <td className="px-3 py-1.5" onClick={(e) => e.stopPropagation()}>
          <input type="checkbox" className="rounded border-[var(--border-default)] accent-[var(--text-primary)]" checked={selected.has(card.id)} onChange={() => toggleSelect(card.id)} />
        </td>
        <td className="px-3 py-1.5" style={{ maxWidth: 260, position: 'sticky', left: 0, background: 'var(--surface-card)' }}>
          {editingCell?.id === card.id && editingCell.field === 'name' ? (
            <input
              autoFocus
              defaultValue={card.name}
              onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== card.name) patchCard(card, { name: v }); setEditingCell(null) }}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditingCell(null) }}
              className="w-full text-sm rounded px-1.5 py-1 border"
              style={{ borderColor: 'var(--text-tertiary)', background: 'var(--surface-input)', color: 'var(--text-primary)' }}
            />
          ) : (
            <div className="flex items-center gap-1.5">
              <span
                className="truncate cursor-pointer"
                style={{ color: 'var(--text-primary)', fontWeight: 500, borderBottom: '1px dashed transparent' }}
                onMouseEnter={(e) => (e.currentTarget.style.borderBottomColor = 'var(--border-strong)')}
                onMouseLeave={(e) => (e.currentTarget.style.borderBottomColor = 'transparent')}
                onClick={() => setEditingCell({ id: card.id, field: 'name' })}
                title={card.name}
              >
                {card.name}
              </span>
              <button
                onClick={() => setEditCard(card)}
                className="opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
                style={{ color: 'var(--text-tertiary)', background: 'none', border: 'none', cursor: 'pointer' }}
                title="Abrir tarefa completa"
                aria-label="Abrir tarefa completa"
              >
                <ExternalLinkIcon className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </td>
        {isVisible('scope') && (
          <td className="px-3 py-1.5" style={{ color: 'var(--text-secondary)', maxWidth: 180 }} onClick={(e) => e.stopPropagation()}>
            {!isEditableType || card._scopeType === 'incident' ? (
              <span className="block truncate" title={scopeLabel(card)}>{scopeLabel(card)}</span>
            ) : editingCell?.id === card.id && editingCell.field === 'origin' ? (
              card._scopeType === 'project' ? (
                <Select autoFocus defaultValue={card._phaseId} onChange={(e) => { moveEntryToPhase(card._scopeId, card._phaseId!, e.target.value, card.id); setEditingCell(null) }} onBlur={() => setEditingCell(null)} className="!py-1.5">
                  {(projects.find((p) => p.id === card._scopeId)?.phases ?? [])
                    .filter((ph) => !ph.isUnassigned)
                    .map((ph) => <option key={ph.id} value={ph.id}>{ph.name}</option>)}
                </Select>
              ) : (
                <div className="min-w-[160px]" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null) && !document.querySelector('[data-oe-nested-popover]')) setEditingCell(null) }}>
                  <MultiSelect
                    values={entryClientIds(card)}
                    onChange={(ids) => updateStandaloneTask(card.id, { clientIds: ids })}
                    options={[...clients].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ id: c.id, label: c.name }))}
                    placeholder="— Sem cliente —"
                    className="flex items-center justify-between gap-2 w-full border border-[var(--text-tertiary)] bg-[var(--surface-input)] px-2 py-0.5 text-xs text-left rounded"
                  />
                </div>
              )
            ) : (
              <span
                className="block truncate cursor-pointer"
                style={{ borderBottom: '1px dashed transparent' }}
                onMouseEnter={(e) => (e.currentTarget.style.borderBottomColor = 'var(--border-strong)')}
                onMouseLeave={(e) => (e.currentTarget.style.borderBottomColor = 'transparent')}
                title={card._scopeType === 'project' ? `${originLabel} — clique pra mudar de fase` : `${originLabel} — clique pra mudar o cliente`}
                onClick={() => setEditingCell({ id: card.id, field: 'origin' })}
              >
                {originLabel}
              </span>
            )}
          </td>
        )}
        {isVisible('owners') && (
          <td className="px-3 py-1.5" onClick={(e) => e.stopPropagation()}>
            {isEditableType ? (
              <OwnersField
                owners={entryOwners(card).filter((o) => o.kind === 'executor')}
                onChange={(next) => patchCard(card, { owners: [...next, ...entryOwners(card).filter((o) => o.kind !== 'executor')] })}
                teamMembers={directoryAsTeam}
                contacts={contactsForCard(card)}
                newContactClientIds={card._clientIds}
                kind="executor"
                max={1}
                inline
              />
            ) : (
              <AvatarStack people={entryOwners(card)} size={20} />
            )}
          </td>
        )}
        {isVisible('status') && (
          <td className="px-3 py-1.5" onClick={(e) => e.stopPropagation()}>
            {isEditableType ? (
              <StatusBadge value={card.status} onChange={(v) => setCardStatus(card, v as EntryStatus)} options={STATUS_OPTIONS} />
            ) : (
              <span style={{ color: 'var(--text-secondary)' }}>{t(`entry.${card.status}` as any)}</span>
            )}
          </td>
        )}
        {isVisible('date') && (
          <td className="px-3 py-1.5" style={{ color: 'var(--text-secondary)' }} onClick={(e) => e.stopPropagation()}>
            {!isEditableType ? (
              endDate ? fmtDate(endDate) : '—'
            ) : editingCell?.id === card.id && editingCell.field === 'planned' ? (
              <input
                type="date"
                autoFocus
                defaultValue={card.plannedEnd ?? ''}
                onBlur={(e) => { if (e.target.value) changeCardDate(card, 'plannedEnd', e.target.value); setEditingCell(null) }}
                className="text-xs rounded px-1 py-0.5 border"
                style={{ borderColor: 'var(--text-tertiary)' }}
              />
            ) : (
              <span
                className="cursor-pointer"
                style={{ borderBottom: '1px dashed var(--border-default)' }}
                onClick={() => setEditingCell({ id: card.id, field: 'planned' })}
              >
                {endDate ? fmtDate(endDate) : 'Definir data'}
              </span>
            )}
          </td>
        )}
        {isVisible('actual') && (
          <td className="px-3 py-1.5" style={{ color: 'var(--text-secondary)' }} onClick={(e) => e.stopPropagation()}>
            {!isEditableType ? '—' : editingCell?.id === card.id && editingCell.field === 'actual' ? (
              <div className="flex items-center gap-1">
                <input type="date" defaultValue={card.actualStart ?? ''} onBlur={(e) => { if (e.target.value) changeCardDate(card, 'actualStart', e.target.value) }} className="text-xs rounded px-1 py-0.5 border" style={{ borderColor: 'var(--text-tertiary)', width: 112 }} title="Início real" />
                <span style={{ color: 'var(--text-disabled)' }}>→</span>
                <input type="date" defaultValue={card.actualEnd ?? ''} onBlur={(e) => { if (e.target.value) changeCardDate(card, 'actualEnd', e.target.value) }} className="text-xs rounded px-1 py-0.5 border" style={{ borderColor: 'var(--text-tertiary)', width: 112 }} title="Fim real" />
                <button onClick={() => setEditingCell(null)} style={{ color: 'var(--text-tertiary)', background: 'none', border: 'none', cursor: 'pointer' }} aria-label="Concluir edição">×</button>
              </div>
            ) : (
              <span className="cursor-pointer" style={{ borderBottom: '1px dashed var(--border-default)' }} onClick={() => setEditingCell({ id: card.id, field: 'actual' })}>
                {card.actualStart && card.actualEnd ? `${fmtDate(card.actualStart)} → ${fmtDate(card.actualEnd)}`
                  : card.actualStart ? `Iniciado ${fmtDate(card.actualStart)}`
                  : '—'}
              </span>
            )}
          </td>
        )}
        {isVisible('signal') && (
          <td className="px-3 py-1.5"><SignalBadges entry={card} today={today} size="sm" /></td>
        )}
      </tr>
    )
  }

  const visibleColCount = 2 + COLUMNS.filter((c) => c.key !== 'name' && isVisible(c.key)).length

  return (
    <div className="p-8 max-w-screen-xl mx-auto">
      {/* Toolbar */}
      <div className="flex items-center gap-2 mb-5 flex-wrap">
        <SearchInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar tarefa..." />
        <ViewToggle
          value={view}
          onChange={setView}
          options={[
            { value: 'kanban', label: t('actions.viewKanban'), icon: <KanbanIcon className="w-3.5 h-3.5" /> },
            { value: 'table', label: t('actions.viewTable'), icon: <ListIcon className="w-3.5 h-3.5" /> },
            { value: 'capacity', label: 'Carga', icon: <UsersGroupIcon className="w-3.5 h-3.5" /> },
            { value: 'cancelled', label: cancelledTasks.length > 0 ? `Canceladas (${cancelledTasks.length})` : 'Canceladas', icon: <ArchiveIcon className="w-3.5 h-3.5" /> },
          ]}
        />
        <div style={{ flex: 1 }} />
        {view !== 'cancelled' && <span className="text-xs tabular-nums" style={{ color: 'var(--text-tertiary)' }}>{filteredCards.length} / {allCards.length}</span>}

        {view === 'table' && <ColumnsMenu columns={COLUMNS} isVisible={isVisible} onToggle={toggleColumn} />}
        {view !== 'capacity' && view !== 'cancelled' && (
          <SortMenu
            title="Ordenar e agrupar"
            groups={[
              { label: 'Ordenar por data', value: dateSortMode, neutral: 'none', onChange: (v) => setDateSortMode(v as typeof dateSortMode), options: [
                { value: 'none', label: 'Sem ordenação' }, { value: 'task', label: 'Data da tarefa' }, { value: 'parent', label: 'Data do projeto/incidente' } ] },
              ...(view === 'table' ? [
                { label: 'Agrupar por', value: groupBy, onChange: (v: string) => setGroupBy(v as typeof groupBy), options: [
                  { value: 'responsible', label: 'Responsável' }, { value: 'origin', label: 'Origem' }, { value: 'none', label: 'Sem agrupamento' } ] },
                ...(groupBy === 'responsible' ? [{ label: 'Papel no agrupamento', value: responsibleRole, onChange: (v: string) => setResponsibleRole(v as typeof responsibleRole), options: [
                  { value: 'executor', label: 'Executor' }, { value: 'validator', label: 'Validador' }, { value: 'both', label: 'Ambos' } ] }] : []),
              ] : []),
            ]}
          />
        )}
        {view !== 'cancelled' && (
        <FilterMenu
          toggles={[
            { label: 'Incluir projetos em backlog', checked: showBacklogProjectTasks, onChange: setShowBacklogProjectTasks },
            { label: 'Somente atrasadas', checked: onlyOverdue, onChange: setOnlyOverdue },
          ]}
          activeCount={filterScope.length + filterMember.length + filterStatus.length + filterClientId.length + (mineRole !== 'all' ? 1 : 0) + (onlyOverdue ? 1 : 0)}
          onClear={() => { setMineRole('all'); setFilterScope([]); setFilterMember([]); setFilterStatus([]); setFilterClientId([]); setOnlyOverdue(false) }}
        >
          <Field label="Minhas tarefas">
            <Select value={mineRole} onChange={(e) => setMineRole(e.target.value as MyRole | 'all')}>
              <option value="all">Todas as tarefas</option>
              <option value="executor">Sou executor</option>
              <option value="validator">Sou validador</option>
              <option value="both">Executor ou validador</option>
            </Select>
          </Field>

          <Field label={t('tasks.filterProject')}>
            <MultiSelect
              values={filterScope}
              onChange={setFilterScope}
              placeholder={t('tasks.filterProject')}
              options={[
                ...projects.filter(p => !p.archived).map(p => ({ id: p.id, label: p.name })),
                ...incidents.map(i => ({ id: i.id, label: i.title })),
              ]}
            />
          </Field>

          <Field label="Cliente">
            <MultiSelect
              values={filterClientId}
              onChange={setFilterClientId}
              placeholder="Todos os clientes"
              options={[...clients].sort((a, b) => a.name.localeCompare(b.name)).map(c => ({ id: c.id, label: c.name }))}
            />
          </Field>

          <Field label={t('tasks.filterMember')}>
            <MultiSelect
              values={filterMember}
              onChange={setFilterMember}
              placeholder={t('tasks.filterMember')}
              options={allMemberOptions}
            />
          </Field>

          <Field label={t('tasks.filterStatus')}>
            <MultiSelect
              values={filterStatus}
              onChange={setFilterStatus}
              placeholder={t('tasks.filterStatus')}
              options={KANBAN_COLS.map(col => ({ id: col.status, label: t(col.labelKey as any) }))}
            />
          </Field>

        </FilterMenu>
        )}
        <Button size="sm" onClick={() => setNewTaskOpen(true)}>{t('addBtn.task')}</Button>
      </div>

      {view === 'table' && (
        <div className="flex items-center gap-2 mb-3">
          <input
            value={quickCreateName}
            onChange={(e) => setQuickCreateName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleQuickCreate() }}
            placeholder="+ Criar tarefa solta rápida — Enter pra salvar (você vira o responsável)"
            className="flex-1 text-sm rounded-[var(--radius-md)] px-3 py-2 border"
            style={{ borderColor: 'var(--border-default)', background: 'var(--surface-card)', color: 'var(--text-primary)' }}
          />
        </div>
      )}

      {/* Content */}
      {view === 'cancelled' ? (
        <CancelledTasksView items={cancelledFiltered} />
      ) : allCards.length === 0 ? (
        <SharedEmptyState
          icon={<CheckCircleIcon className="w-9 h-9" />}
          title={t('tasks.emptyTitle')}
          description={t('tasks.emptySubtitle')}
          action={{ label: t('tasks.newTask'), onClick: () => setNewTaskOpen(true) }}
        />
      ) : view === 'table' ? (
        <div className="oe-card overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-10">
              <tr style={{ background: 'var(--surface-subtle)' }}>
                <th className="w-8 px-3 py-2" />
                <th className="text-left px-3 py-2 text-xs font-medium" style={{ color: 'var(--text-tertiary)', position: 'sticky', left: 0, background: 'var(--surface-subtle)' }}>
                  {groupBy === 'none' ? (
                    <SortableHeader label="Nome" field="name" sortField={sortField} sortDir={sortDir} onSort={toggleSort} />
                  ) : 'Nome'}
                </th>
                {isVisible('scope') && (
                  <th className="text-left px-3 py-2 text-xs font-medium" style={{ color: 'var(--text-tertiary)' }}>Origem</th>
                )}
                {isVisible('owners') && (
                  <th className="text-left px-3 py-2 text-xs font-medium" style={{ color: 'var(--text-tertiary)' }}>Responsáveis</th>
                )}
                {isVisible('status') && (
                  <th className="text-left px-3 py-2 text-xs font-medium" style={{ color: 'var(--text-tertiary)' }}>Status</th>
                )}
                {isVisible('date') && (
                  <th className="text-left px-3 py-2 text-xs font-medium" style={{ color: 'var(--text-tertiary)' }}>Previsto</th>
                )}
                {isVisible('actual') && (
                  <th className="text-left px-3 py-2 text-xs font-medium" style={{ color: 'var(--text-tertiary)' }}>Duração real</th>
                )}
                {isVisible('signal') && (
                  <th className="text-left px-3 py-2 text-xs font-medium" style={{ color: 'var(--text-tertiary)' }}>Sinal</th>
                )}
              </tr>
            </thead>
            {taskGroups.map((group) => {
              const collapsed = collapsedGroups.has(group.key)
              const activeCount = group.cards.filter((c) => c.status !== 'done').length
              return (
                <tbody key={group.key} className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                  {groupBy !== 'none' && (
                    <tr>
                      <td colSpan={visibleColCount} className="px-3 py-2" style={{ background: 'var(--surface-subtle)', borderTop: '1px solid var(--border-default)' }}>
                        <button
                          onClick={() => toggleGroup(group.key)}
                          aria-expanded={!collapsed}
                          aria-label={`${collapsed ? 'Expandir' : 'Recolher'} grupo ${group.label}`}
                          className="flex items-center gap-2 text-xs font-medium"
                          style={{ color: 'var(--text-secondary)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                        >
                          <span aria-hidden="true">{collapsed ? '▸' : '▾'}</span>
                          {group.label}
                          <span style={{ color: 'var(--text-tertiary)', fontWeight: 400 }}>
                            {activeCount} ativa{activeCount !== 1 ? 's' : ''} · {group.cards.length} no total
                          </span>
                        </button>
                      </td>
                    </tr>
                  )}
                  {!collapsed && group.cards.map((card) => <TaskRow key={`${group.key}:${card.id}`} card={card} />)}
                </tbody>
              )
            })}
          </table>
        </div>
      ) : view === 'capacity' ? (
        <CapacityView
          tasks={capacityTasks}
          today={today}
          onSeePerson={(key) => { setFilterMember([key]); setView('table') }}
        />
      ) : (
        <DndContext
          sensors={sensors}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={() => setActiveId(null)}
        >
          <div className="oe-kanban" style={{ gridTemplateColumns: `repeat(${KANBAN_COLS.length}, minmax(272px, 1fr))`, gap: 12 }}>
            {KANBAN_COLS.map(col => (
              <KanbanColumn
                key={col.status}
                status={col.status}
                labelKey={col.labelKey}
                cards={(() => {
                  const inCol = sortedCards.filter(c => boardStatus(c, today) === col.status)
                  return dateSortMode !== 'none' ? applyDateOrder(inCol) : inCol
                })()}
                onEdit={setEditCard}
                onAdd={(status) => { setNewTaskStatus(status); setNewTaskOpen(true) }}
              />
            ))}
          </div>
          <DragOverlay>
            {activeCard && <TaskCard card={activeCard} ghost />}
          </DragOverlay>
        </DndContext>
      )}

      {/* New task modal — project field starts empty (standalone); pick a project to link it */}
      <EntryModal
        open={newTaskOpen}
        mode="create"
        allowStandalone
        defaultStatus={newTaskStatus}
        onClose={() => { setNewTaskOpen(false); setNewTaskStatus(undefined) }}
      />

      {/* Edit task modal */}
      {editCard && editCard._scopeType === 'incident' && (
        <IncidentEntryModal
          open
          mode="edit"
          incidentId={editCard._scopeId}
          entry={editCard}
          onClose={() => setEditCard(null)}
        />
      )}
      {editCard && editCard._scopeType === 'project' && editCard._phaseId && (
        <EntryModal
          open
          mode="edit"
          entry={editCard}
          entryProjectId={editCard._scopeId}
          entryPhaseId={editCard._phaseId}
          allowStandalone
          onClose={() => setEditCard(null)}
        />
      )}
      {editCard && editCard._scopeType === 'standalone' && (
        <EntryModal
          open
          mode="edit"
          entry={editCard}
          allowStandalone
          onClose={() => setEditCard(null)}
        />
      )}

      <SelectionBar count={selected.size} onClear={() => setSelected(new Set())}>
        <Select onChange={(e) => { if (e.target.value) applyBulkStatus(e.target.value as EntryStatus) }} value="" className="!py-1.5">
          <option value="" disabled>Alterar status...</option>
          {KANBAN_COLS.map((col) => <option key={col.status} value={col.status}>{t(col.labelKey as any)}</option>)}
        </Select>
        <button
          onClick={() => { setBulkOwners([]); setBulkOwnersOpen(true) }}
          className="text-xs px-2 py-1 rounded-[var(--radius-md)]"
          style={{ background: 'rgba(255,255,255,0.15)' }}
        >
          Alterar responsável
        </button>
        <button
          onClick={() => setBulkCancelOpen(true)}
          className="text-xs px-2 py-1 rounded-[var(--radius-md)]"
          style={{ background: 'rgba(255,255,255,0.15)' }}
        >
          Cancelar tarefas
        </button>
      </SelectionBar>

      <CancelTasksModal
        open={bulkCancelOpen}
        names={[...selected].map((id) => allCards.find((c) => c.id === id)?.name).filter((n): n is string => !!n)}
        onConfirm={applyBulkCancel}
        onClose={() => setBulkCancelOpen(false)}
      />

      {bulkOwnersOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.3)' }} onClick={() => setBulkOwnersOpen(false)}>
          <div className="rounded-[var(--radius-lg)] p-5 w-full max-w-sm" style={{ background: 'var(--surface-card)' }} onClick={(e) => e.stopPropagation()}>
            <p className="text-sm font-medium mb-3" style={{ color: 'var(--text-primary)' }}>Alterar responsável de {selected.size} item(ns)</p>
            <OwnersField owners={bulkOwners} onChange={setBulkOwners} teamMembers={directoryAsTeam} contacts={bulkOwnerContacts} />
            <div className="flex justify-end gap-2 mt-4">
              <button onClick={() => setBulkOwnersOpen(false)} className="text-sm px-3 py-1.5 rounded-[var(--radius-md)]" style={{ color: 'var(--text-secondary)' }}>Cancelar</button>
              <button onClick={applyBulkOwners} className="text-sm px-3 py-1.5 rounded-[var(--radius-md)] text-white" style={{ background: 'var(--oe-primary)' }}>Aplicar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
