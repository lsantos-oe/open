import { useMemo, useState, useEffect } from 'react'
import { useAppliedQuery } from '@/utils/quickAccess'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { DndContext, DragEndEvent, DragStartEvent, DragOverlay, PointerSensor, useSensor, useSensors, useDroppable, useDraggable } from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'
import { useAppStore } from '@/store/useAppStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input, Select, Field } from '@/components/ui/Input'
import { DateField } from '@/components/ui/DatePicker'
import { SelectionBar } from '@/components/ui/SelectionBar'
import { StatusDot } from '@/components/ui/StatusDot'
import { AvatarStack } from '@/components/ui/AvatarStack'
import { FilterMenu } from '@/components/ui/FilterMenu'
import { ColumnsMenu } from '@/components/ui/ColumnsMenu'
import { SortableHeader } from '@/components/ui/SortableHeader'
import { MultiSelect } from '@/components/ui/MultiSelect'
import { EmptyState } from '@/components/ui/EmptyState'
import { SearchInput } from '@/components/ui/SearchInput'
import { ViewToggle } from '@/components/ui/ViewToggle'
import { ListIcon, KanbanIcon, SupportIcon } from '@/components/ui/icons'
import { isIncidentMine, ownerKey } from '@/utils/involvement'
import { contactsForClients } from '@/utils/contacts'
import OwnersField from '@/components/plan/OwnersField'
import { useSort } from '@/hooks/useSort'
import { useColumnVisibility, ColumnDef } from '@/hooks/useColumnVisibility'
import { Incident, IncidentStatus, Probability, EntryOwner, TeamMember, RequestType, RequestChannel } from '@/types'
import { REQUEST_CATEGORIES, REQUEST_CHANNELS, REQUEST_TYPES, labelOf } from '@/utils/playbook'
import { SearchableSelect } from '@/components/ui/SearchableSelect'
import { exportIncidentsCsv } from '@/utils/exportListsCsv'
import RichTextInput from '@/components/editor/RichTextInput'

const COLUMNS: ColumnDef[] = [
  { key: 'title', label: 'Título', locked: true },
  { key: 'requestType', label: 'Tipo' },
  { key: 'clients', label: 'Clientes' },
  { key: 'owner', label: 'Responsável' },
  { key: 'status', label: 'Status' },
  { key: 'priority', label: 'Prioridade' },
  { key: 'deadline', label: 'Prazo' },
]

function suggestDeadline(priority: Probability): string {
  const days = priority === 'high' ? 2 : priority === 'medium' ? 5 : 10
  const d = new Date()
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

const STATUS_COLOR: Record<IncidentStatus, string> = {
  open: 'var(--text-tertiary)',
  in_progress: 'var(--color-info-text)',
  waiting_on_client: 'var(--color-warning-text)',
  resolved: 'var(--color-success-text)',
  closed: 'var(--text-disabled)',
}

const PRIORITY_COLOR: Record<Probability, string> = {
  low: 'var(--text-tertiary)',
  medium: 'var(--color-warning-text)',
  high: 'var(--color-danger-text)',
}

const KANBAN_STATUSES: IncidentStatus[] = ['open', 'in_progress', 'waiting_on_client', 'resolved', 'closed']

// ─── Kanban de incidentes (arrastar entre raias muda o status) ───────────────

function IncidentCard({ incident, clientLabel, onClick, ghost = false }: {
  incident: Incident
  clientLabel: string
  onClick?: () => void
  ghost?: boolean
}) {
  const { t } = useTranslation()
  return (
    <div
      onClick={onClick}
      role="button"
      className="w-full text-left rounded-[var(--radius-xl)] p-3 hover:shadow-[var(--shadow-sm)] transition-all"
      style={{ background: 'var(--surface-card)', boxShadow: ghost ? 'var(--shadow-md)' : undefined }}
    >
      <div className="flex items-center gap-1.5 mb-1.5">
        <span className="flex-1 truncate text-[11.5px] font-medium" style={{ color: 'var(--text-tertiary)' }}>{clientLabel || '—'}</span>
        <span
          title={`${t('incident.priority' as any) === 'incident.priority' ? 'Prioridade' : t('incident.priority' as any)}: ${t(`risk.${incident.priority}`)}`}
          aria-label={`Prioridade ${t(`risk.${incident.priority}`)}`}
          className="shrink-0"
          style={{ width: 7, height: 7, borderRadius: 1, background: PRIORITY_COLOR[incident.priority] }}
        />
      </div>
      <p className="font-medium text-[13px] mb-2 line-clamp-2" style={{ color: 'var(--text-primary)' }}>{incident.title}</p>
      <div className="flex items-center justify-between">
        <AvatarStack people={incident.owner ? [incident.owner] : []} size={18} />
        <span className="text-[11.5px]" style={{ color: 'var(--text-tertiary)' }}>{t(`risk.${incident.priority}`)}</span>
      </div>
    </div>
  )
}

function DraggableIncident({ incident, clientLabel, onOpen }: { incident: Incident; clientLabel: string; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: incident.id })
  return (
    <div
      ref={setNodeRef}
      style={transform ? { transform: CSS.Translate.toString(transform) } : undefined}
      {...listeners}
      {...attributes}
      data-board-card
      className={`cursor-grab active:cursor-grabbing touch-none ${isDragging ? 'opacity-30' : ''}`}
    >
      <IncidentCard incident={incident} clientLabel={clientLabel} onClick={isDragging ? undefined : onOpen} />
    </div>
  )
}

function IncidentColumn({ status, incidents, clientNames, onOpen }: {
  status: IncidentStatus
  incidents: Incident[]
  clientNames: (ids: string[]) => string
  onOpen: (id: string) => void
}) {
  const { t } = useTranslation()
  const { setNodeRef, isOver } = useDroppable({ id: status })
  return (
    <div
      className="rounded-[var(--radius-xl)] p-3 min-h-[300px] flex flex-col"
      style={{
        background: 'var(--surface-subtle)', minWidth: 0,
        outline: isOver ? '2px solid var(--text-primary)' : '2px solid transparent', transition: 'outline 0.1s',
      }}
    >
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>{t(`incident.status_${status}`)}</span>
        <span className="rounded-[var(--radius-pill)] text-xs px-2 py-0.5 font-medium" style={{ background: 'var(--surface-card)', color: 'var(--text-secondary)' }}>
          {incidents.length}
        </span>
      </div>
      {/* A raia inteira (não só a lista) recebe o card solto — mesmo com a raia vazia */}
      <div ref={setNodeRef} className="space-y-2 flex-1">
        {incidents.map((i) => (
          <DraggableIncident key={i.id} incident={i} clientLabel={clientNames(i.clientIds)} onOpen={() => onOpen(i.id)} />
        ))}
      </div>
    </div>
  )
}

export default function IncidentsPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [activeIncidentId, setActiveIncidentId] = useState<string | null>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const { incidents, clients, projects, contacts, teamDirectory, settings, createIncident, addIncidentEntry, addIncidentStakeholder, updateIncident, updateIncidentStatus, linkIncidentClient } = useAppStore()
  const { user } = useAuthStore()

  const [view, setView] = useState<'list' | 'kanban'>(() =>
    (localStorage.getItem('pb-support-view') as 'list' | 'kanban') ?? 'list',
  )
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<string[]>([])
  const [priorityFilter, setPriorityFilter] = useState<string[]>([])
  const [clientFilter, setClientFilter] = useState<string[]>([])
  const [ownerFilter, setOwnerFilter] = useState<string[]>([])
  const [onlyMine, setOnlyMine] = useState(false)
  useAppliedQuery((q) => {
    const v = q.get('view'); if (v === 'list' || v === 'kanban') setView(v)
    if (q.get('mine') === '1') setOnlyMine(true)
  })

  useEffect(() => { localStorage.setItem('pb-support-view', view) }, [view])
  const [showAdd, setShowAdd] = useState(false)
  const [title, setTitle] = useState('')
  const [newClientIds, setNewClientIds] = useState<string[]>([])
  const [newProjectIds, setNewProjectIds] = useState<string[]>([])
  const [newStakeholders, setNewStakeholders] = useState<EntryOwner[]>([])
  const [clientSearch, setClientSearch] = useState('')
  const [projectSearch, setProjectSearch] = useState('')
  const [newOwners, setNewOwners] = useState<EntryOwner[]>([])
  const [priority, setPriority] = useState<Probability>('medium')
  const [impact, setImpact] = useState<Probability>('medium')
  const [deadline, setDeadline] = useState('')
  const [templateId, setTemplateId] = useState('')
  const [requestType, setRequestType] = useState<RequestType | ''>('')
  const [categories, setCategories] = useState<string[]>([])
  const [channel, setChannel] = useState<RequestChannel | ''>('')
  const [requesterId, setRequesterId] = useState('')
  const [typeFilter, setTypeFilter] = useState<string[]>([])
  const [description, setDescription] = useState('')
  // Pergunta "criar a tarefa-espelho?": a última resposta fica guardada (começa marcada).
  const [mirror, setMirror] = useState<boolean>(() => { try { return localStorage.getItem('pb-incident-mirror') !== '0' } catch { return true } })
  useEffect(() => { try { localStorage.setItem('pb-incident-mirror', mirror ? '1' : '0') } catch { /* sem armazenamento: segue */ } }, [mirror])
  const [descKey, setDescKey] = useState(0) // o editor só lê o texto inicial ao montar: abrir o modal ou trocar de template o remonta

  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkOwnersOpen, setBulkOwnersOpen] = useState(false)
  const [bulkOwners, setBulkOwners] = useState<EntryOwner[]>([])
  const [bulkClientOpen, setBulkClientOpen] = useState(false)
  const [bulkClientId, setBulkClientId] = useState('')

  const directoryAsTeam: TeamMember[] = useMemo(
    () => teamDirectory.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name ?? p.email ?? '', role: '', email: p.email ?? undefined, userId: p.id })),
    [teamDirectory],
  )

  // Options come from owners actually assigned on incidents (not just the
  // registered-user directory) so contact/free-text responsáveis are filterable too.
  const ownerOptions = useMemo(() => {
    const seen = new Map<string, string>()
    for (const i of incidents) if (i.owner) seen.set(ownerKey(i.owner), i.owner.name)
    return [...seen.entries()].map(([id, name]) => ({ id, label: name })).sort((a, b) => a.label.localeCompare(b.label))
  }, [incidents])

  function handleIncidentDragEnd(e: DragEndEvent) {
    setActiveIncidentId(null)
    if (!e.over) return
    const status = String(e.over.id) as IncidentStatus
    if (!KANBAN_STATUSES.includes(status)) return
    const incident = incidents.find((i) => i.id === e.active.id)
    if (incident && incident.status !== status) updateIncidentStatus(incident.id, status)
  }

  function clientNames(clientIds: string[]): string {
    return clientIds.map((id) => clients.find((c) => c.id === id)?.name).filter(Boolean).join(', ') || '—'
  }

  const filtered = useMemo(() => {
    return incidents.filter((i) => {
      if (onlyMine && !isIncidentMine(i, user?.id)) return false
      if (search.trim()) {
        const haystack = (i.title + ' ' + clientNames(i.clientIds)).toLowerCase()
        if (!haystack.includes(search.trim().toLowerCase())) return false
      }
      if (statusFilter.length > 0 && !statusFilter.includes(i.status)) return false
      if (priorityFilter.length > 0 && !priorityFilter.includes(i.priority)) return false
      if (typeFilter.length > 0 && !typeFilter.includes(i.requestType ?? 'none')) return false
      if (clientFilter.length > 0 && !clientFilter.some((id) => i.clientIds.includes(id))) return false
      if (ownerFilter.length > 0 && (!i.owner || !ownerFilter.includes(ownerKey(i.owner)))) return false
      return true
    })
  }, [incidents, search, statusFilter, priorityFilter, typeFilter, clientFilter, ownerFilter, onlyMine, user])

  const { sortField, sortDir, toggleSort, sortItems } = useSort<Incident>({
    title: (i) => i.title,
    requestType: (i) => i.requestType ?? '',
    clients: (i) => clientNames(i.clientIds),
    owner: (i) => i.owner?.name ?? '',
    status: (i) => i.status,
    priority: (i) => i.priority,
    deadline: (i) => i.deadline ?? '',
  }, 'title')
  const { isVisible, toggle: toggleColumn } = useColumnVisibility('support.columns', COLUMNS)
  const sorted = sortItems(filtered)

  function openAdd() {
    setDescription(''); setDescKey((k) => k + 1)
    setTitle(''); setNewClientIds([]); setNewProjectIds([]); setNewStakeholders([]); setClientSearch(''); setProjectSearch('')
    setNewOwners([]); setPriority('medium'); setImpact('medium'); setDeadline(''); setTemplateId('')
    setRequestType(''); setCategories([]); setChannel(''); setRequesterId('')
    setShowAdd(true)
  }

  const [searchParams, setSearchParams] = useSearchParams()
  useEffect(() => {
    if (searchParams.get('new') === '1') {
      openAdd()
      setSearchParams({}, { replace: true })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  function toggleNewClient(clientId: string) {
    setNewClientIds((prev) => {
      const next = prev.includes(clientId) ? prev.filter((id) => id !== clientId) : [...prev, clientId]
      // Drop any picked project that no longer belongs to the (updated) client filter.
      setNewProjectIds((prevProjects) =>
        next.length === 0 ? prevProjects : prevProjects.filter((pid) => {
          const proj = projects.find((p) => p.id === pid)
          return !!proj?.clientIds.some((id) => next.includes(id))
        }),
      )
      return next
    })
  }

  function toggleNewProject(projectId: string) {
    setNewProjectIds((prev) => prev.includes(projectId) ? prev.filter((id) => id !== projectId) : [...prev, projectId])
  }

  const filteredNewClients = useMemo(
    () => [...clients].sort((a, b) => a.name.localeCompare(b.name)).filter((c) => c.name.toLowerCase().includes(clientSearch.trim().toLowerCase())),
    [clients, clientSearch],
  )

  const filteredNewProjects = useMemo(
    () => [...projects]
      .filter((p) => !p.archived && (newClientIds.length === 0 || p.clientIds.some((id) => newClientIds.includes(id))))
      .filter((p) => p.name.toLowerCase().includes(projectSearch.trim().toLowerCase()))
      .sort((a, b) => a.name.localeCompare(b.name)),
    [projects, newClientIds, projectSearch],
  )

  const stakeholderContacts = useMemo(
    () => newClientIds.length > 0 ? contactsForClients(contacts, newClientIds) : [],
    [contacts, newClientIds],
  )

  const bulkOwnerContacts = useMemo(() => {
    const clientIds = [...new Set(incidents.filter((i) => selected.has(i.id)).flatMap((i) => i.clientIds))]
    return clientIds.length > 0 ? contactsForClients(contacts, clientIds) : []
  }, [contacts, incidents, selected])

  function handlePriorityChange(p: Probability) {
    setPriority(p)
    if (!deadline) setDeadline(suggestDeadline(p))
  }

  function applyTemplate(id: string) {
    setTemplateId(id)
    const tpl = settings.incidentTemplates.find((t) => t.id === id)
    if (!tpl) return
    setPriority(tpl.priority)
    setImpact(tpl.impact)
    if (!deadline) setDeadline(suggestDeadline(tpl.priority))
    // A descrição padrão do template só entra se o campo ainda não foi escrito à mão.
    if (!description.trim() && tpl.description) { setDescription(tpl.description); setDescKey((k) => k + 1) }
  }

  function handleCreate() {
    if (!title.trim() || newClientIds.length === 0 || !newOwners[0] || !requestType) return
    const id = createIncident({
      title: title.trim(),
      requestType,
      categories,
      channel: channel || undefined,
      requesterContactId: requesterId || undefined,
      description: description.trim() || undefined,
      priority,
      impact,
      deadline: deadline || undefined,
      clientIds: newClientIds,
      projectIds: newProjectIds,
      owner: newOwners[0],
      mirrorTask: mirror,
    })
    for (const stakeholder of newStakeholders) addIncidentStakeholder(id, stakeholder)
    const tpl = settings.incidentTemplates.find((t) => t.id === templateId)
    if (tpl) {
      for (const taskTitle of tpl.taskTitles) {
        addIncidentEntry(id, {
          name: taskTitle, type: 'task', responsible: '', dependsOn: [], riskFlag: 'none', status: 'pending', order: 0,
        })
      }
    }
    setShowAdd(false)
    navigate(`/support/${id}`)
  }

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  function applyBulkStatus(status: IncidentStatus) {
    for (const id of selected) updateIncidentStatus(id, status)
    setSelected(new Set())
  }

  function applyBulkPriority(p: Probability) {
    for (const id of selected) updateIncident(id, { priority: p })
    setSelected(new Set())
  }

  function applyBulkOwner() {
    const owner = bulkOwners[0]
    if (!owner) return
    for (const id of selected) updateIncident(id, { owner })
    setSelected(new Set())
    setBulkOwnersOpen(false)
  }

  function applyBulkClient() {
    if (!bulkClientId) return
    for (const id of selected) linkIncidentClient(id, bulkClientId)
    setSelected(new Set())
    setBulkClientOpen(false)
  }

  return (
    <div className="p-8 max-w-screen-xl mx-auto">
      {incidents.length > 0 && (
        <div className="flex items-center gap-2 mb-5 flex-wrap">
          <SearchInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar incidente..." />
          <ViewToggle
            value={view}
            onChange={setView}
            options={[
              { value: 'list', label: t('project.viewList'), icon: <ListIcon className="w-3.5 h-3.5" /> },
              { value: 'kanban', label: t('actions.viewKanban'), icon: <KanbanIcon className="w-3.5 h-3.5" /> },
            ]}
          />
          <div className="flex-1" />
          <span className="text-xs tabular-nums" style={{ color: 'var(--text-tertiary)' }}>{filtered.length} / {incidents.length}</span>
          {view === 'list' && <ColumnsMenu columns={COLUMNS} isVisible={isVisible} onToggle={toggleColumn} />}
          <FilterMenu
          toggles={[{ label: 'Só os meus', checked: onlyMine, onChange: setOnlyMine }]}
            activeCount={statusFilter.length + priorityFilter.length + typeFilter.length + clientFilter.length + ownerFilter.length}
            onClear={() => { setStatusFilter([]); setPriorityFilter([]); setTypeFilter([]); setClientFilter([]); setOwnerFilter([]) }}
          >
            <Field label={t('incident.colClients')}>
              <MultiSelect
                values={clientFilter}
                onChange={setClientFilter}
                placeholder={t('project.allClients')}
                options={[...clients].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ id: c.id, label: c.name }))}
              />
            </Field>
            <Field label="Responsável">
              <MultiSelect
                values={ownerFilter}
                onChange={setOwnerFilter}
                placeholder="Todos os responsáveis"
                options={ownerOptions}
              />
            </Field>
            <Field label={t('incident.colStatus')}>
              <MultiSelect
                values={statusFilter}
                onChange={setStatusFilter}
                placeholder={t('incident.filterAllStatus')}
                options={(['open', 'in_progress', 'waiting_on_client', 'resolved', 'closed'] as IncidentStatus[]).map((s) => ({ id: s, label: t(`incident.status_${s}`) }))}
              />
            </Field>
            <Field label="Tipo">
              <MultiSelect
                values={typeFilter}
                onChange={setTypeFilter}
                placeholder="Todos os tipos"
                options={[...REQUEST_TYPES.map((r) => ({ id: r.id as string, label: r.label })), { id: 'none', label: 'Sem tipo' }]}
              />
            </Field>
            <Field label={t('incident.colPriority')}>
              <MultiSelect
                values={priorityFilter}
                onChange={setPriorityFilter}
                placeholder={t('incident.filterAllPriority')}
                options={[
                  { id: 'low', label: t('risk.low') },
                  { id: 'medium', label: t('risk.medium') },
                  { id: 'high', label: t('risk.high') },
                ]}
              />
            </Field>
          </FilterMenu>
          <Button size="sm" onClick={openAdd}>{t('addBtn.incident')}</Button>
        </div>
      )}

      {incidents.length === 0 ? (
        <EmptyState icon={<SupportIcon className="w-9 h-9" />} title={t('incident.noIncidents')} action={{ label: t('incident.createFirst'), onClick: openAdd }} />
      ) : filtered.length === 0 ? (
        <EmptyState icon={<SupportIcon className="w-9 h-9" />} title="Nenhum incidente encontrado com esses filtros." />
      ) : view === 'kanban' ? (
        <DndContext
          sensors={sensors}
          onDragStart={(e: DragStartEvent) => setActiveIncidentId(String(e.active.id))}
          onDragEnd={handleIncidentDragEnd}
          onDragCancel={() => setActiveIncidentId(null)}
        >
          <div className="oe-kanban gap-4" style={{ gridTemplateColumns: 'repeat(5, minmax(272px, 1fr))' }}>
            {KANBAN_STATUSES.map((status) => (
              <IncidentColumn
                key={status}
                status={status}
                incidents={sorted.filter((i) => i.status === status)}
                clientNames={clientNames}
                onOpen={(id) => navigate(`/support/${id}`)}
              />
            ))}
          </div>
          <DragOverlay>
            {activeIncidentId && (() => {
              const inc = incidents.find((i) => i.id === activeIncidentId)
              return inc ? <IncidentCard incident={inc} clientLabel={clientNames(inc.clientIds)} ghost /> : null
            })()}
          </DragOverlay>
        </DndContext>
      ) : (
        <div className="oe-card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-10">
              <tr style={{ background: 'var(--surface-subtle)' }}>
                <th className="px-4 py-2" style={{ width: 32 }} />
                <th className="text-left px-4 py-2 font-medium" style={{ color: 'var(--text-tertiary)' }}>
                  <SortableHeader label={t('incident.colTitle')} field="title" sortField={sortField} sortDir={sortDir} onSort={toggleSort} />
                </th>
                {isVisible('requestType') && (
                  <th className="text-left px-4 py-2 font-medium" style={{ color: 'var(--text-tertiary)' }}>
                    <SortableHeader label="Tipo" field="requestType" sortField={sortField} sortDir={sortDir} onSort={toggleSort} />
                  </th>
                )}
                {isVisible('clients') && (
                  <th className="text-left px-4 py-2 font-medium" style={{ color: 'var(--text-tertiary)' }}>
                    <SortableHeader label={t('incident.colClients')} field="clients" sortField={sortField} sortDir={sortDir} onSort={toggleSort} />
                  </th>
                )}
                {isVisible('owner') && (
                  <th className="text-left px-4 py-2 font-medium" style={{ color: 'var(--text-tertiary)' }}>
                    <SortableHeader label="Responsável" field="owner" sortField={sortField} sortDir={sortDir} onSort={toggleSort} />
                  </th>
                )}
                {isVisible('status') && (
                  <th className="text-left px-4 py-2 font-medium" style={{ color: 'var(--text-tertiary)' }}>
                    <SortableHeader label={t('incident.colStatus')} field="status" sortField={sortField} sortDir={sortDir} onSort={toggleSort} />
                  </th>
                )}
                {isVisible('priority') && (
                  <th className="text-left px-4 py-2 font-medium" style={{ color: 'var(--text-tertiary)' }}>
                    <SortableHeader label={t('incident.colPriority')} field="priority" sortField={sortField} sortDir={sortDir} onSort={toggleSort} />
                  </th>
                )}
                {isVisible('deadline') && (
                  <th className="text-left px-4 py-2 font-medium" style={{ color: 'var(--text-tertiary)' }}>
                    <SortableHeader label={t('incident.colDeadline')} field="deadline" sortField={sortField} sortDir={sortDir} onSort={toggleSort} />
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
              {sorted.map((i) => (
                <tr
                  key={i.id}
                  onClick={() => navigate(`/support/${i.id}`)}
                  className="cursor-pointer transition-colors"
                  onMouseEnter={e => (e.currentTarget.style.background = 'var(--surface-subtle)')}
                  onMouseLeave={e => (e.currentTarget.style.background = '')}
                >
                  <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" className="rounded border-[var(--border-default)] accent-[var(--text-primary)]" checked={selected.has(i.id)} onChange={() => toggleSelect(i.id)} />
                  </td>
                  <td className="px-4 py-3 font-medium" style={{ maxWidth: 260 }}>
                    <span className="block truncate" style={{ color: 'var(--text-primary)' }} title={i.title}>{i.title}</span>
                  </td>
                  {isVisible('requestType') && (
                    <td className="px-4 py-3 text-xs" style={{ color: i.requestType === 'evolucao' ? 'var(--color-info-text)' : 'var(--text-secondary)' }}>
                      {i.requestType ? labelOf(REQUEST_TYPES, i.requestType) : '—'}
                      {i.evolution && <span className="ml-1" title="Decisão do FDE registrada">✓</span>}
                    </td>
                  )}
                  {isVisible('clients') && (
                    <td className="px-4 py-3" style={{ color: 'var(--text-secondary)', maxWidth: 200 }}>
                      <span className="block truncate" title={clientNames(i.clientIds)}>{clientNames(i.clientIds)}</span>
                    </td>
                  )}
                  {isVisible('owner') && (
                    <td className="px-4 py-3">
                      <AvatarStack people={i.owner ? [i.owner] : []} size={20} />
                    </td>
                  )}
                  {isVisible('status') && (
                    <td className="px-4 py-3"><StatusDot color={STATUS_COLOR[i.status]} label={t(`incident.status_${i.status}`)} /></td>
                  )}
                  {isVisible('priority') && (
                    <td className="px-4 py-3"><StatusDot color={PRIORITY_COLOR[i.priority]} label={t(`risk.${i.priority}`)} /></td>
                  )}
                  {isVisible('deadline') && (
                    <td className="px-4 py-3" style={{ color: 'var(--text-secondary)' }}>{i.deadline ?? '—'}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={showAdd}
        title={t('incident.newTitle')}
        onClose={() => setShowAdd(false)}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowAdd(false)}>{t('actions.cancel')}</Button>
            <Button onClick={handleCreate} disabled={!title.trim() || newClientIds.length === 0 || !newOwners[0] || !requestType}>{t('actions.create')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          {settings.incidentTemplates.length > 0 && (
            <Field label="Template (opcional)">
              <Select value={templateId} onChange={(e) => applyTemplate(e.target.value)}>
                <option value="">Nenhum</option>
                {settings.incidentTemplates.map((tpl) => <option key={tpl.id} value={tpl.id}>{tpl.name}</option>)}
              </Select>
            </Field>
          )}
          <Field label="Tipo da solicitação" required hint="Incidente e ajuste ficam na sustentação. Evolução vai para o FDE dono da conta avaliar um ciclo.">
            <div className="flex gap-2">
              {REQUEST_TYPES.map((rt) => (
                <button
                  key={rt.id}
                  type="button"
                  title={rt.hint}
                  onClick={() => setRequestType(rt.id)}
                  className="flex-1 py-1.5 text-xs font-medium rounded-[var(--radius-md)] border transition-colors"
                  style={{
                    borderColor: requestType === rt.id ? 'var(--text-primary)' : 'var(--border-default)',
                    background: requestType === rt.id ? 'var(--text-primary)' : 'var(--surface-subtle)',
                    color: requestType === rt.id ? 'var(--surface-page)' : 'var(--text-secondary)',
                  }}
                >
                  {rt.label}
                </button>
              ))}
            </div>
          </Field>
          <Field label={t('incident.colTitle')} required>
            <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Categorias">
              <MultiSelect values={categories} onChange={setCategories} placeholder="Selecionar..." options={REQUEST_CATEGORIES.map((c) => ({ id: c, label: c }))} />
            </Field>
            <Field label="Canal de entrada">
              <Select value={channel} onChange={(e) => setChannel(e.target.value as RequestChannel | '')}>
                <option value="">Não informado</option>
                {REQUEST_CHANNELS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </Select>
            </Field>
          </div>
          <Field label={t('incident.description')}>
            <RichTextInput key={descKey} initialMarkdown={description} onChange={setDescription} uploadScope="incident_new" minHeight={90} />
          </Field>
          <Field label={t('incident.colClients')} required>
            {clients.length > 3 && (
              <Input
                value={clientSearch}
                onChange={(e) => setClientSearch(e.target.value)}
                placeholder="Buscar cliente..."
                className="mb-2"
              />
            )}
            <div className="border rounded-[var(--radius-lg)] max-h-40 overflow-y-auto p-2 space-y-1" style={{ borderColor: 'var(--border-default)' }}>
              {filteredNewClients.length === 0 ? (
                <p className="text-xs px-1 py-1" style={{ color: 'var(--text-tertiary)' }}>
                  {clients.length === 0 ? 'Nenhum cliente cadastrado ainda.' : 'Nada encontrado.'}
                </p>
              ) : (
                filteredNewClients.map((c) => (
                  <label key={c.id} className="flex items-center gap-2.5 p-1 rounded hover:bg-[var(--surface-subtle)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newClientIds.includes(c.id)}
                      onChange={() => toggleNewClient(c.id)}
                      className="rounded border-[var(--border-strong)] accent-[var(--text-primary)]"
                    />
                    <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>{c.name}</span>
                  </label>
                ))
              )}
            </div>
          </Field>
          <Field label={t('incident.colProjects' as any)}>
            {projects.length > 3 && (
              <Input
                value={projectSearch}
                onChange={(e) => setProjectSearch(e.target.value)}
                placeholder="Buscar projeto..."
                className="mb-2"
              />
            )}
            <div className="border rounded-[var(--radius-lg)] max-h-40 overflow-y-auto p-2 space-y-1" style={{ borderColor: 'var(--border-default)' }}>
              {filteredNewProjects.length === 0 ? (
                <p className="text-xs px-1 py-1" style={{ color: 'var(--text-tertiary)' }}>Nada encontrado.</p>
              ) : (
                filteredNewProjects.map((p) => (
                  <label key={p.id} className="flex items-center gap-2.5 p-1 rounded hover:bg-[var(--surface-subtle)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newProjectIds.includes(p.id)}
                      onChange={() => toggleNewProject(p.id)}
                      className="rounded border-[var(--border-strong)] accent-[var(--text-primary)]"
                    />
                    <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>{p.name}</span>
                  </label>
                ))
              )}
            </div>
          </Field>
          <Field label="Solicitante (contato do cliente)">
            <SearchableSelect
              value={requesterId}
              onChange={setRequesterId}
              options={stakeholderContacts.map((c) => ({ id: c.id, label: c.name, sublabel: c.role }))}
              placeholder={newClientIds.length === 0 ? 'Escolha o cliente primeiro' : 'Selecionar contato...'}
              emptyOptionLabel="Não informado"
              disabled={newClientIds.length === 0}
            />
          </Field>
          <Field label="Responsável" required>
            <OwnersField owners={newOwners.slice(0, 1)} onChange={(owners) => setNewOwners(owners.slice(-1))} teamMembers={directoryAsTeam} contacts={stakeholderContacts} newContactClientIds={newClientIds} max={1} />
          </Field>
          <Field label={t('incident.stakeholders' as any)}>
            <OwnersField owners={newStakeholders} onChange={setNewStakeholders} teamMembers={directoryAsTeam} contacts={stakeholderContacts} newContactClientIds={newClientIds} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('incident.priority')} hint="Urgência de resolução: Alta = ação imediata, Média = prazo normal, Baixa = pode aguardar.">
              <Select value={priority} onChange={(e) => handlePriorityChange(e.target.value as Probability)}>
                <option value="low">{t('risk.low')}</option>
                <option value="medium">{t('risk.medium')}</option>
                <option value="high">{t('risk.high')}</option>
              </Select>
            </Field>
            <Field label={t('incident.impact')} hint="Quanto esse incidente afeta a operação do cliente: Alta = trava processos/muitos usuários, Média = afeta parcialmente, Baixa = afeta pouco.">
              <Select value={impact} onChange={(e) => setImpact(e.target.value as Probability)}>
                <option value="low">{t('risk.low')}</option>
                <option value="medium">{t('risk.medium')}</option>
                <option value="high">{t('risk.high')}</option>
              </Select>
            </Field>
          </div>
          <Field label={t('incident.deadline')}>
            <DateField value={deadline} onChange={setDeadline} />
          </Field>
          <label className="flex items-start gap-2.5 p-3 rounded-[var(--radius-lg)] cursor-pointer" style={{ background: 'var(--surface-subtle)' }}>
            <input
              type="checkbox"
              checked={mirror}
              onChange={(e) => setMirror(e.target.checked)}
              className="mt-0.5 rounded border-[var(--border-strong)] accent-[var(--text-primary)]"
            />
            <span className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>
              <span className="font-medium" style={{ color: 'var(--text-primary)' }}>Criar a tarefa-espelho da resolução</span>
              <br />
              Uma tarefa já nasce neste incidente, com o mesmo responsável, prazo e descrição, para acompanhar a resolução.
            </span>
          </label>
        </div>
      </Modal>

      <SelectionBar count={selected.size} onClear={() => setSelected(new Set())}>
        <Select onChange={(e) => { if (e.target.value) applyBulkStatus(e.target.value as IncidentStatus) }} value="" className="!py-1.5">
          <option value="" disabled>Alterar status...</option>
          {(['open', 'in_progress', 'waiting_on_client', 'resolved', 'closed'] as IncidentStatus[]).map((s) => (
            <option key={s} value={s}>{t(`incident.status_${s}`)}</option>
          ))}
        </Select>
        <Select onChange={(e) => { if (e.target.value) applyBulkPriority(e.target.value as Probability) }} value="" className="!py-1.5">
          <option value="" disabled>Alterar prioridade...</option>
          <option value="low">{t('risk.low')}</option>
          <option value="medium">{t('risk.medium')}</option>
          <option value="high">{t('risk.high')}</option>
        </Select>
        <button
          onClick={() => { setBulkOwners([]); setBulkOwnersOpen(true) }}
          className="text-xs px-2 py-1 rounded-[var(--radius-md)]"
          style={{ background: 'rgba(255,255,255,0.15)' }}
        >
          Alterar responsável
        </button>
        <button
          onClick={() => { setBulkClientId(''); setBulkClientOpen(true) }}
          className="text-xs px-2 py-1 rounded-[var(--radius-md)]"
          style={{ background: 'rgba(255,255,255,0.15)' }}
        >
          Vincular cliente
        </button>
      </SelectionBar>

      <Modal
        open={bulkOwnersOpen}
        title={`Alterar responsável de ${selected.size} item(ns)`}
        onClose={() => setBulkOwnersOpen(false)}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setBulkOwnersOpen(false)}>{t('actions.cancel')}</Button>
            <Button onClick={applyBulkOwner} disabled={!bulkOwners[0]}>{t('actions.apply')}</Button>
          </>
        }
      >
        <OwnersField owners={bulkOwners.slice(0, 1)} onChange={(owners) => setBulkOwners(owners.slice(-1))} teamMembers={directoryAsTeam} contacts={bulkOwnerContacts} max={1} />
      </Modal>

      <Modal
        open={bulkClientOpen}
        title={`Vincular cliente a ${selected.size} item(ns)`}
        onClose={() => setBulkClientOpen(false)}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setBulkClientOpen(false)}>{t('actions.cancel')}</Button>
            <Button onClick={applyBulkClient} disabled={!bulkClientId}>{t('actions.apply')}</Button>
          </>
        }
      >
        <Field label={t('incident.colClients')}>
          <Select value={bulkClientId} onChange={(e) => setBulkClientId(e.target.value)}>
            <option value="">—</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
      </Modal>

      {incidents.length > 0 && (
        <div className="mt-8 flex justify-center">
          <button
            onClick={() => exportIncidentsCsv(sorted, clients)}
            className="text-xs transition-colors"
            style={{ color: 'var(--text-disabled)' }}
            onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-tertiary)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-disabled)')}
          >
            <span className="mr-1">↓</span>Exportar CSV
          </button>
        </div>
      )}
    </div>
  )
}
