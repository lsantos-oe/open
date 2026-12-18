/**
 * Conversion functions between Supabase DB rows (snake_case) and
 * Zustand store types (camelCase).
 */

import { entryClientIds } from './entryClients'
import type {
  Project, Phase, Entry, EntryComment, EntryOwner, Link, Risk, ActionTask, ReportLink,
  DelayLogEntry, TeamMember, ProjectCharter, EntryType, EntryStatus,
  RiskFlag, ProjectStatus, ProjectType, AppLanguage,
  DelayResponsibility, DelayType, OpenPoint, OpenPointStatus, OpenPointPriority,
  MeetingLog, MeetingItem, HistoryEntry, HistoryEventType, DiaryComment,
  Client, ClientContact, ClientCsAssignment, ClientStatus,
  Incident, IncidentStatus, Probability, Impact,
  PhaseStatusInfo, PhaseHealth, PhaseSituation, PhaseSide, ReportModel,
  ServiceFormat, ClientSlot, ModelSituation, CycleDaysChange, RequestType, RequestChannel, IncidentEvolution, ProjectCycle,
} from '@/types'

import type {
  DbProject, DbPhase, DbEntry, DbComment, DbDelayLog, DbRisk, DbReportLink,
  DbCharter, DbLink, DbTeamMember, DbActionTask, DbSubtaskJson,
  DbCommentJson, DbProjectFull, DbProjectFlat, DbOpenPoint,
  DbMeetingLog, DbHistory, DbDiaryComment,
  DbClient, DbClientContact, DbContactClientLink, DbClientCsAssignment,
  DbIncident, DbIncidentClient, DbIncidentProject, DbIncidentStakeholder, DbReportModel,
} from '@/types/database'

// ─── DB → Store ───────────────────────────────────────────────────────────────

function dbCommentJsonToStore(c: DbCommentJson): EntryComment {
  return {
    id: c.id,
    author: c.author,
    text: c.text,
    createdAt: c.created_at,
  }
}

function dbLinkToStore(l: DbLink): Link {
  return { id: l.id, label: l.label, url: l.url }
}

function dbTeamMemberToStore(m: DbTeamMember): TeamMember {
  return { id: m.id, name: m.name, role: m.role, email: m.email, userId: m.user_id }
}

function dbActionTaskToStore(t: DbActionTask): ActionTask {
  return {
    id: t.id,
    description: t.description,
    responsible: t.responsible,
    dueDate: t.due_date,
    done: t.done,
  }
}

function dbSubtaskToStore(s: DbSubtaskJson): Entry {
  return {
    id: s.id,
    type: s.type,
    name: s.name,
    responsible: s.responsible,
    dependsOn: s.depends_on ?? [],
    isCritical: s.is_critical ?? false,
    plannedStart: s.planned_start,
    plannedEnd: s.planned_end,
    baselineStart: s.baseline_start,
    baselineEnd: s.baseline_end,
    plannedDate: s.planned_date,
    baselineDate: s.baseline_date,
    actualStart: s.actual_start,
    actualEnd: s.actual_end,
    durationDays: s.duration_days,
    durationHours: s.duration_hours,
    riskFlag: s.risk_flag ?? 'none',
    status: s.status ?? 'pending',
    statusOverride: s.status_override ?? undefined,
    responsibleMemberId: s.responsible_member_id,
    responsibleMode: s.responsible_member_id ? 'member' : 'free',
    order: s.order ?? 0,
    comments: (s.comments ?? []).map(dbCommentJsonToStore),
    links: (s.links ?? []).map(dbLinkToStore),
    subtasks: [],
  }
}

function dbEntryToStore(row: DbEntry, comments: DbComment[]): Entry {
  const entryComments: EntryComment[] = comments
    .filter(c => c.entry_id === row.id)
    .sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''))
    .map(c => ({
      id: c.id,
      author: c.author_name ?? 'Anônimo',
      text: c.text,
      createdAt: c.created_at ?? new Date().toISOString(),
      authorId: c.author_id ?? undefined,
      authorAvatar: c.author_avatar ?? undefined,
      parentId: c.parent_id ?? undefined,
      updatedAt: c.updated_at ?? undefined,
    }))

  // Migrate owners from responsible/responsibleMemberId if not stored
  let owners: EntryOwner[] = []
  if (Array.isArray(row.owners) && row.owners.length > 0) {
    owners = row.owners as EntryOwner[]
  } else if (row.responsible) {
    owners = [{
      id: row.responsible_member_id ?? row.responsible,
      type: row.responsible_member_id ? 'member' : 'text',
      memberId: row.responsible_member_id ?? undefined,
      name: row.responsible,
    }]
  }

  return {
    id: row.id,
    type: row.type,
    name: row.name,
    description: row.description ?? undefined,
    clientIds: row.client_ids?.length ? row.client_ids : row.client_id ? [row.client_id] : [],
    clientId: row.client_ids?.[0] ?? row.client_id ?? undefined,
    responsible: row.responsible ?? '',
    dependsOn: (row.depends_on as string[]) ?? [],
    isCritical: row.is_critical ?? false,
    plannedStart: row.planned_start ?? undefined,
    plannedEnd: row.planned_end ?? undefined,
    baselineStart: row.baseline_start ?? undefined,
    baselineEnd: row.baseline_end ?? undefined,
    plannedDate: row.planned_date ?? undefined,
    baselineDate: row.baseline_date ?? undefined,
    actualStart: row.actual_start ?? undefined,
    actualEnd: row.actual_end ?? undefined,
    durationDays: row.duration_days ?? undefined,
    durationHours: row.duration_hours ?? undefined,
    riskFlag: (row.risk_flag as RiskFlag) ?? 'none',
    status: (row.status as EntryStatus) ?? 'pending',
    statusOverride: row.status_override ?? undefined,
    responsibleMemberId: row.responsible_member_id ?? undefined,
    responsibleMode: row.responsible_member_id ? 'member' : 'free',
    owners,
    hiddenFromPlan: row.hidden_from_plan ?? undefined,
    isDocumentation: row.is_documentation || undefined,
    cycleId: row.cycle_id ?? undefined,
    order: row.order ?? 0,
    parentEntryId: row.parent_entry_id ?? undefined,
    comments: entryComments,
    links: ((row.links as DbLink[] | null) ?? []).map(dbLinkToStore),
    subtasks: ((row.subtasks as DbSubtaskJson[] | null) ?? []).map(dbSubtaskToStore),
    createdAt: row.created_at ?? undefined,
    updatedAt: row.updated_at ?? undefined,
    createdById: row.created_by ?? undefined,
    updatedById: row.updated_by ?? undefined,
    lastActivityAt: row.last_activity_at ?? undefined,
    cancellation: row.cancelled_at
      ? {
          at: row.cancelled_at,
          byId: row.cancelled_by ?? undefined,
          reason: row.cancel_reason ?? 'other',
          note: row.cancel_note ?? undefined,
          fromStatus: ((row.cancelled_from_status ?? row.status) as EntryStatus) ?? 'pending',
        }
      : undefined,
  }
}

export function dbPhaseToStore(row: DbPhase, entries: DbEntry[], comments: DbComment[]): Phase {
  const phaseEntries = entries
    .filter(e => e.phase_id === row.id && !e.cancelled_at)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map(e => dbEntryToStore(e, comments))

  return {
    id: row.id,
    name: row.name,
    order: row.order ?? 0,
    entries: phaseEntries,
    isUnassigned: row.is_unassigned ?? false,
    ...phaseStatusFromDb(row),
  }
}

/** Colunas de status da fase → statusInfo (só existe se alguma coluna estiver preenchida). */
function phaseStatusFromDb(row: DbPhase): { statusInfo?: PhaseStatusInfo } {
  const info: PhaseStatusInfo = {
    health: (row.health as PhaseHealth | null) ?? undefined,
    situation: (row.situation as PhaseSituation | null) ?? undefined,
    summary: row.status_summary ?? undefined,
    nextStep: row.next_step ?? undefined,
    withWhom: row.with_whom?.length ? (row.with_whom as PhaseSide[]) : undefined,
    updatedAt: row.status_updated_at ?? undefined,
    updatedBy: row.status_updated_by ?? undefined,
  }
  return Object.values(info).some((v) => v !== undefined) ? { statusInfo: info } : {}
}

/** statusInfo → colunas (null quando vazio, para limpar). */
export function phaseStatusToDb(info: PhaseStatusInfo | undefined) {
  return {
    health: info?.health ?? null,
    situation: info?.situation ?? null,
    status_summary: info?.summary?.trim() || null,
    next_step: info?.nextStep?.trim() || null,
    with_whom: info?.withWhom?.length ? info.withWhom : null,
    status_updated_at: info?.updatedAt ?? null,
    status_updated_by: info?.updatedBy ?? null,
  }
}

function dbCharterToStore(db: DbCharter): ProjectCharter {
  return {
    sponsor: db.sponsor,
    objectives: db.objectives,
    scope: db.scope,
    outOfScope: db.out_of_scope,
    successCriteria: db.success_criteria,
    constraints: db.constraints,
    assumptions: db.assumptions,
    budget: db.budget,
  }
}

/** Same-domain, permanent public URL for a report link — the browser fetches
 *  the HTML from Supabase Storage via JS (PublicReportPage) and renders it
 *  itself, rather than navigating straight to the storage host. This avoids
 *  depending on how Supabase Storage serves the file's Content-Type/
 *  Content-Disposition for direct navigation, and keeps the link on our own
 *  origin so it stays valid regardless of which Supabase project backs it. */
/** Endereço do Open. No navegador vem da página; no servidor (assistente no Discord) não há página, então o runtime
 *  informa o endereço em `__APP_ORIGIN__`. */
function appOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) return window.location.origin
  return (globalThis as { __APP_ORIGIN__?: string }).__APP_ORIGIN__ ?? ''
}

export function dbReportModelToStore(row: DbReportModel): ReportModel {
  return { id: row.id, name: row.name, config: row.config ?? {}, createdAt: row.created_at, updatedAt: row.updated_at, createdBy: row.created_by ?? undefined }
}

function dbReportLinkToStore(row: DbReportLink): ReportLink {
  const fileId = row.storage_path.split('/').pop()?.replace(/\.html$/i, '')
  const url = row.project_id && fileId
    ? `${appOrigin()}/report/${row.project_id}/${fileId}`
    : undefined
  return {
    id: row.id,
    storagePath: row.storage_path,
    label: row.label,
    generatedAt: row.generated_at ?? new Date().toISOString(),
    createdBy: row.created_by ?? undefined,
    comment: row.comment ?? undefined,
    url,
  }
}

function dbRiskToStore(row: DbRisk): Risk {
  return {
    id: row.id,
    description: row.description,
    probability: row.probability ?? 'low',
    impact: row.impact ?? 'low',
    score: row.score ?? 1,
    status: row.status ?? 'open',
    owner: row.owner ?? '',
    dueDate: row.due_date ?? undefined,
    linkedEntryIds: (row.linked_entry_ids as string[]) ?? [],
    actionTasks: ((row.action_tasks as DbActionTask[] | null) ?? []).map(dbActionTaskToStore),
  }
}

function dbOpenPointToStore(row: DbOpenPoint, comments: DbDiaryComment[]): OpenPoint {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? undefined,
    status: (row.status as OpenPointStatus) ?? 'open',
    priority: (row.priority as OpenPointPriority) ?? 'medium',
    responsible: row.owner ?? undefined,
    dueDate: row.due_date ?? undefined,
    linkedEntryId: row.linked_entry_id ?? undefined,
    linkedPhaseId: row.linked_phase_id ?? undefined,
    side: (row.side as OpenPoint['side']) ?? undefined,
    kind: (row.kind as OpenPoint['kind']) ?? undefined,
    resolution: row.resolution_note ?? undefined,
    resolvedAt: row.resolved_at ?? undefined,
    resolvedBy: row.resolved_by ?? undefined,
    createdAt: row.created_at ?? new Date().toISOString(),
    createdBy: row.created_by ?? undefined,
    comments: comments
      .filter(c => c.parent_type === 'open_point' && c.parent_id === row.id)
      .sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''))
      .map(dbDiaryCommentToStore),
    attachments: [],
  }
}

function dbDiaryCommentToStore(row: DbDiaryComment): DiaryComment {
  return {
    id: row.id,
    author: row.author_name ?? 'Anônimo',
    text: row.text,
    createdAt: row.created_at ?? new Date().toISOString(),
  }
}

function dbMeetingLogToStore(row: DbMeetingLog, comments: DbDiaryComment[]): MeetingLog {
  return {
    id: row.id,
    title: row.title,
    date: row.date,
    participants: (row.participants as EntryOwner[] | null) ?? [],
    notes: row.notes ?? undefined,
    items: (row.items as MeetingItem[] | null) ?? [],
    comments: comments
      .filter(c => c.parent_type === 'meeting' && c.parent_id === row.id)
      .sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''))
      .map(dbDiaryCommentToStore),
    attachments: (row.attachments as MeetingLog['attachments']) ?? [],
    createdAt: row.created_at ?? new Date().toISOString(),
    createdBy: row.created_by ?? undefined,
  }
}

function dbHistoryToStore(row: DbHistory, comments: DbDiaryComment[]): HistoryEntry {
  return {
    id: row.id,
    event: row.event as HistoryEventType,
    title: row.title,
    detail: row.detail ?? undefined,
    linkedId: row.linked_id ?? undefined,
    linkedType: (row.linked_type as HistoryEntry['linkedType']) ?? undefined,
    isManualNote: row.type === 'manual',
    createdAt: row.date ?? new Date().toISOString(),
    createdBy: row.author_id ?? undefined,
    comments: comments
      .filter(c => c.parent_type === 'history' && c.parent_id === row.id)
      .sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''))
      .map(dbDiaryCommentToStore),
  }
}

function dbDelayLogToStore(row: DbDelayLog): DelayLogEntry {
  return {
    id: row.id,
    date: (row.created_at ?? new Date().toISOString()).split('T')[0],
    entryId: row.entry_id ?? '',
    entryName: row.entry_name ?? '',
    days: row.days ?? 0,
    responsibility: (row.responsibility as DelayResponsibility) ?? 'internal',
    type: (row.type as DelayType) ?? 'execution',
    description: row.description ?? '',
    comments: '',
    triggeredBy: (row.triggered_by as 'manual' | 'cascade') ?? 'manual',
  }
}

/** Reconstruct a full Project from all fetched DB rows. */
export function dbProjectToStore(data: DbProjectFull): Project {
  const { project, phases, entries, comments, delay_log, risks, report_links, project_clients, open_points, meeting_logs, history, diary_comments } = data

  const sortedPhases = [...phases].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))

  return {
    id: project.id,
    name: project.name,
    client: project.client ?? '',
    clientId: project.client_id ?? undefined,
    clientIds: (project_clients ?? []).map((pc) => pc.client_id),
    type: (project.type as ProjectType) ?? 'nova_conta',
    pm: project.pm ?? '',
    pmMemberId: project.pm_member_id ?? undefined,
    devLead: project.dev_lead ?? undefined,
    devLeadMemberId: project.dev_lead_member_id ?? undefined,
    devType: (project.dev_type as 'integration' | 'application') ?? undefined,
    devIntegration: project.dev_integration ?? undefined,
    language: (project.language as AppLanguage) ?? 'pt',
    status: (project.status as ProjectStatus) ?? 'planning',
    baselineSetAt: project.baseline_set_at ?? undefined,
    overview: project.overview ?? undefined,
    charter: project.charter ? dbCharterToStore(project.charter as DbCharter) : undefined,
    charterDoc: project.charter_doc ?? undefined,
    proposalLink: project.proposal_link ?? undefined,
    dealLink: project.deal_link ?? undefined,
    team: ((project.team as DbTeamMember[] | null) ?? []).map(dbTeamMemberToStore),
    links: ((project.links as DbLink[] | null) ?? []).map(dbLinkToStore),
    phases: sortedPhases.map(ph => dbPhaseToStore(ph, entries, comments)),
    risks: risks.map(dbRiskToStore),
    reportLinks: (report_links ?? []).map(dbReportLinkToStore),
    reportModels: (data.report_models ?? []).map(dbReportModelToStore),
    delayLog: delay_log.map(dbDelayLogToStore),
    openPoints: open_points.map(op => dbOpenPointToStore(op, diary_comments)),
    meetings: meeting_logs.map(m => dbMeetingLogToStore(m, diary_comments)),
    history: history.map(h => dbHistoryToStore(h, diary_comments)),
    archived: project.archived ?? false,
    hidden: project.hidden ?? false,
  }
}

// ─── Store → DB ───────────────────────────────────────────────────────────────

function storeCharterToDb(c: ProjectCharter): DbCharter {
  return {
    sponsor: c.sponsor,
    objectives: c.objectives,
    scope: c.scope,
    out_of_scope: c.outOfScope,
    success_criteria: c.successCriteria,
    constraints: c.constraints,
    assumptions: c.assumptions,
    budget: c.budget,
  }
}

function storeLinkToDb(l: Link): DbLink {
  return { id: l.id, label: l.label, url: l.url }
}

function storeTeamMemberToDb(m: TeamMember): DbTeamMember {
  return { id: m.id, name: m.name, role: m.role, email: m.email, user_id: m.userId }
}

function storeActionTaskToDb(t: ActionTask): DbActionTask {
  return {
    id: t.id,
    description: t.description,
    responsible: t.responsible,
    due_date: t.dueDate,
    done: t.done,
  }
}

function storeSubtaskToDb(e: Entry): DbSubtaskJson {
  return {
    id: e.id,
    type: e.type,
    name: e.name,
    responsible: e.responsible,
    depends_on: e.dependsOn,
    is_critical: e.isCritical,
    planned_start: e.plannedStart,
    planned_end: e.plannedEnd,
    baseline_start: e.baselineStart,
    baseline_end: e.baselineEnd,
    planned_date: e.plannedDate,
    baseline_date: e.baselineDate,
    actual_start: e.actualStart,
    actual_end: e.actualEnd,
    duration_days: e.durationDays,
    duration_hours: e.durationHours,
    risk_flag: e.riskFlag,
    status: e.status,
    status_override: e.statusOverride,
    responsible_member_id: e.responsibleMemberId,
    order: e.order,
    comments: e.comments.map(c => ({
      id: c.id,
      author: c.author,
      text: c.text,
      created_at: c.createdAt,
    })),
    links: e.links.map(storeLinkToDb),
  }
}

function storeEntryToDb(entry: Entry, phaseId: string | null, projectId: string | null, userId: string, incidentId?: string): DbEntry {
  const now = new Date().toISOString()
  // Prefer the owner tagged as executor (Fase 7.6) — falls back to owners[0] for
  // legacy rows saved before Executor/Validador existed, where order is arbitrary.
  const primaryOwner = entry.owners && entry.owners.length > 0
    ? (entry.owners.find(o => o.kind === 'executor') ?? entry.owners[0])
    : undefined
  return {
    id: entry.id,
    project_id: projectId,
    phase_id: phaseId,
    incident_id: incidentId ?? null,
    client_id: entryClientIds(entry)[0] ?? null,
    client_ids: entryClientIds(entry),
    type: entry.type,
    name: entry.name,
    description: entry.description ?? null,
    responsible: (primaryOwner ? primaryOwner.name : entry.responsible) || null,
    responsible_member_id: (primaryOwner ? (primaryOwner.type === 'member' ? primaryOwner.memberId : undefined) : entry.responsibleMemberId) ?? null,
    depends_on: entry.dependsOn.length > 0 ? entry.dependsOn : null,
    is_critical: entry.isCritical,
    planned_start: entry.plannedStart ?? null,
    planned_end: entry.plannedEnd ?? null,
    baseline_start: entry.baselineStart ?? null,
    baseline_end: entry.baselineEnd ?? null,
    planned_date: entry.plannedDate ?? null,
    baseline_date: entry.baselineDate ?? null,
    planned_time: null,
    actual_start: entry.actualStart ?? null,
    actual_end: entry.actualEnd ?? null,
    duration_days: entry.durationDays ?? null,
    duration_hours: entry.durationHours ?? null,
    risk_flag: entry.riskFlag,
    status: entry.status,
    status_override: entry.statusOverride ?? null,
    parent_entry_id: entry.parentEntryId ?? null,
    order: entry.order,
    subtasks: entry.subtasks.length > 0 ? entry.subtasks.map(storeSubtaskToDb) : null,
    links: entry.links.length > 0 ? entry.links.map(storeLinkToDb) : null,
    owners: entry.owners && entry.owners.length > 0 ? entry.owners : null,
    hidden_from_plan: entry.hiddenFromPlan ?? null,
    is_documentation: entry.isDocumentation ?? false,
    cycle_id: entry.cycleId ?? null,
    created_at: now,
    created_by: userId,
    updated_at: now,
    updated_by: userId,
    // Mirrors whatever's already in memory — never defaults to "now" here.
    // Only the store actions that represent real activity (status/owner/date/
    // description change, a comment) set entry.lastActivityAt before this
    // runs; every other write (reorder, move phase, cascade-shifted
    // dependents) must leave an untouched entry's last_activity_at alone.
    last_activity_at: entry.lastActivityAt ?? null,
  }
}

function storePhaseToDb(phase: Phase, projectId: string): DbPhase {
  return {
    id: phase.id,
    project_id: projectId,
    name: phase.name,
    order: phase.order,
    created_at: new Date().toISOString(),
    is_unassigned: phase.isUnassigned ?? false,
    ...phaseStatusToDb(phase.statusInfo),
  }
}

function storeReportLinkToDb(link: ReportLink, projectId: string, userId: string): DbReportLink {
  return {
    id: link.id,
    project_id: projectId,
    storage_path: link.storagePath,
    label: link.label,
    generated_at: link.generatedAt,
    created_by: userId,
    comment: link.comment ?? null,
  }
}

function storeRiskToDb(risk: Risk, projectId: string, userId: string): DbRisk {
  const now = new Date().toISOString()
  return {
    id: risk.id,
    project_id: projectId,
    description: risk.description,
    probability: risk.probability,
    impact: risk.impact,
    score: risk.score,
    status: risk.status,
    owner: risk.owner || null,
    due_date: risk.dueDate ?? null,
    linked_entry_ids: risk.linkedEntryIds.length > 0 ? risk.linkedEntryIds : null,
    action_tasks: risk.actionTasks.length > 0 ? risk.actionTasks.map(storeActionTaskToDb) : null,
    created_at: now,
    created_by: userId,
    updated_at: now,
  }
}

function storeDelayLogToDb(entry: DelayLogEntry, projectId: string, userId: string): DbDelayLog {
  return {
    id: entry.id,
    project_id: projectId,
    entry_id: entry.entryId || null,
    entry_name: entry.entryName || null,
    days: entry.days,
    description: entry.description || null,
    responsibility: entry.responsibility,
    type: entry.type,
    triggered_by: entry.triggeredBy,
    created_at: entry.date,
    created_by: userId,
  }
}

/** Extract top-level entry comments as separate DB comment rows. */
function storeEntryCommentsToDb(
  entry: Entry,
  projectId: string,
): DbComment[] {
  // Pais antes das respostas: o upsert em lote precisa encontrar o comentário respondido.
  return [...entry.comments].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(c => ({
    id: c.id,
    project_id: projectId,
    entry_id: entry.id,
    author_id: c.authorId ?? null,
    author_name: c.author,
    author_avatar: c.authorAvatar ?? null,
    text: c.text,
    created_at: c.createdAt,
    parent_id: c.parentId ?? null,
    updated_at: c.updatedAt ?? null,
  }))
}

/**
 * Flatten a full store Project into all DB rows needed for upsert.
 * `userId` is the authenticated user's id for audit columns.
 */
export function storeProjectToDb(project: Project, userId: string): DbProjectFlat {
  const now = new Date().toISOString()

  const projectRow: DbProject = {
    id: project.id,
    name: project.name,
    client: project.client || null,
    client_id: project.clientId ?? null,
    type: project.type,
    pm: project.pm || null,
    pm_member_id: project.pmMemberId ?? null,
    dev_lead: project.devLead ?? null,
    dev_lead_member_id: project.devLeadMemberId ?? null,
    dev_type: project.devType ?? null,
    dev_integration: project.devIntegration ?? null,
    language: project.language,
    status: project.status,
    baseline_set_at: project.baselineSetAt ?? null,
    overview: project.overview ?? null,
    charter: project.charter ? storeCharterToDb(project.charter) : null,
    proposal_link: project.proposalLink ?? null,
    deal_link: project.dealLink ?? null,
    team: project.team.length > 0 ? project.team.map(storeTeamMemberToDb) : null,
    links: project.links.length > 0 ? project.links.map(storeLinkToDb) : null,
    archived: project.archived ?? false,
    hidden: project.hidden ?? false,
    created_at: now,
    created_by: userId,
    updated_at: now,
    updated_by: userId,
  }

  const phases: DbPhase[] = project.phases.map(ph => storePhaseToDb(ph, project.id))

  const entries: DbEntry[] = []
  const comments: DbComment[] = []

  for (const phase of project.phases) {
    for (const entry of phase.entries) {
      entries.push(storeEntryToDb(entry, phase.id, project.id, userId))
      comments.push(...storeEntryCommentsToDb(entry, project.id))
    }
  }

  const risks: DbRisk[] = project.risks.map(r => storeRiskToDb(r, project.id, userId))
  const delay_log: DbDelayLog[] = project.delayLog.map(d => storeDelayLogToDb(d, project.id, userId))

  return { project: projectRow, phases, entries, comments, delay_log, risks }
}

export { dbRiskToStore, dbDelayLogToStore, dbEntryToStore as dbEntryToStorePartial, storeRiskToDb, storeEntryToDb, storeDelayLogToDb, dbReportLinkToStore, storeReportLinkToDb }

// ─── Clients (Carteira) ────────────────────────────────────────────────────

export function dbClientContactToStore(row: DbClientContact, links: DbContactClientLink[]): ClientContact {
  return {
    id: row.id,
    name: row.name,
    role: row.role ?? undefined,
    email: row.email ?? undefined,
    phone: row.phone ?? undefined,
    clientIds: links.filter((l) => l.contact_id === row.id).map((l) => l.client_id),
    createdAt: row.created_at ?? undefined,
  }
}

function dbCsAssignmentToStore(row: DbClientCsAssignment): ClientCsAssignment {
  return {
    id: row.id,
    owner: row.owner as EntryOwner,
    assignedAt: row.assigned_at,
    note: row.note ?? undefined,
  }
}

export function dbClientToStore(row: DbClient, csHistory: DbClientCsAssignment[]): Client {
  return {
    id: row.id,
    name: row.name,
    country: row.country ?? undefined,
    ploomesLink: row.ploomes_link ?? undefined,
    notes: row.notes ?? undefined,
    status: (row.status as ClientStatus) ?? 'sustentacao_novos_projetos',
    owners: (row.owners as EntryOwner[] | null) ?? [],
    csHistory: csHistory
      .filter(h => h.client_id === row.id)
      .map(dbCsAssignmentToStore)
      .sort((a, b) => a.assignedAt.localeCompare(b.assignedAt)),
    createdAt: row.created_at ?? new Date().toISOString(),
    archived: row.archived ?? false,
    fdeOwnerId: row.fde_owner_id ?? undefined,
    fdeOperatorIds: row.fde_operator_ids ?? [],
    squadId: row.squad_id ?? undefined,
    serviceFormat: (row.service_format as ServiceFormat | null) ?? undefined,
    slot: (row.slot as ClientSlot | null) ?? undefined,
    modelSituation: (row.model_situation as ModelSituation | null) ?? 'fora_modelo',
    cycleDays: row.cycle_days ?? 20,
    cycleDaysChanged: (row.cycle_days_changed as CycleDaysChange | null) ?? undefined,
    wauTarget: row.wau_target != null ? Number(row.wau_target) : 65,
  }
}

export function storeClientToDb(c: Client, userId: string): DbClient {
  return {
    id: c.id,
    name: c.name,
    country: c.country ?? null,
    ploomes_link: c.ploomesLink ?? null,
    notes: c.notes ?? null,
    status: c.status,
    owners: c.owners.length > 0 ? c.owners : null,
    created_at: new Date().toISOString(),
    created_by: userId,
    archived: c.archived ?? false,
    fde_owner_id: c.fdeOwnerId ?? null,
    fde_operator_ids: c.fdeOperatorIds ?? [],
    squad_id: c.squadId ?? null,
    service_format: c.serviceFormat ?? null,
    slot: c.slot ?? null,
    model_situation: c.modelSituation ?? 'fora_modelo',
    cycle_days: c.cycleDays ?? 20,
    wau_target: c.wauTarget ?? 65,
  }
}

export function storeClientContactToDb(contact: ClientContact): DbClientContact {
  return {
    id: contact.id,
    name: contact.name,
    role: contact.role ?? null,
    email: contact.email ?? null,
    phone: contact.phone ?? null,
    created_at: contact.createdAt ?? new Date().toISOString(),
  }
}

export function storeCsAssignmentToDb(assignment: ClientCsAssignment, clientId: string, userId: string): DbClientCsAssignment {
  return {
    id: assignment.id,
    client_id: clientId,
    owner: assignment.owner,
    assigned_at: assignment.assignedAt,
    note: assignment.note ?? null,
    created_at: new Date().toISOString(),
    created_by: userId,
  }
}

// ─── Incidents (Sustentação) ────────────────────────────────────────────────

export interface DbIncidentFull {
  incident: DbIncident
  clientLinks: DbIncidentClient[]
  projectLinks: DbIncidentProject[]
  stakeholders: DbIncidentStakeholder[]
  entries: DbEntry[]
  comments: DbComment[]
  openPoints: DbOpenPoint[]
  history: DbHistory[]
  diaryComments: DbDiaryComment[]
}

export function dbIncidentToStore(data: DbIncidentFull): Incident {
  const { incident, clientLinks, projectLinks, stakeholders, entries, comments, openPoints, history, diaryComments } = data
  return {
    id: incident.id,
    requestType: (incident.request_type as RequestType | null) ?? undefined,
    categories: incident.categories ?? [],
    channel: (incident.channel as RequestChannel | null) ?? undefined,
    requesterContactId: incident.requester_contact_id ?? undefined,
    evolution: (incident.evolution as IncidentEvolution | null) ?? undefined,
    title: incident.title,
    description: incident.description ?? undefined,
    owner: incident.owner ? (incident.owner as EntryOwner) : undefined,
    status: incident.status as IncidentStatus,
    statusChangedAt: incident.status_changed_at,
    resolvedAt: incident.resolved_at ?? undefined,
    priority: incident.priority as Probability,
    impact: incident.impact as Impact,
    deadline: incident.deadline ?? undefined,
    clientIds: clientLinks.filter(l => l.incident_id === incident.id).map(l => l.client_id),
    projectIds: projectLinks.filter(l => l.incident_id === incident.id).map(l => l.project_id),
    stakeholders: stakeholders.filter(s => s.incident_id === incident.id).map(s => s.owner as EntryOwner),
    entries: entries
      .filter(e => e.incident_id === incident.id && !e.cancelled_at)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map(e => dbEntryToStore(e, comments)),
    openPoints: openPoints.filter(op => op.incident_id === incident.id).map(op => dbOpenPointToStore(op, diaryComments)),
    history: history.filter(h => h.incident_id === incident.id).map(h => dbHistoryToStore(h, diaryComments)),
    createdAt: incident.created_at ?? new Date().toISOString(),
    createdBy: incident.created_by ?? undefined,
  }
}

export function storeIncidentToDb(incident: Incident, userId: string): DbIncident {
  return {
    id: incident.id,
    title: incident.title,
    description: incident.description ?? null,
    owner: incident.owner ?? null,
    status: incident.status,
    status_changed_at: incident.statusChangedAt,
    resolved_at: incident.resolvedAt ?? null,
    priority: incident.priority,
    impact: incident.impact,
    deadline: incident.deadline ?? null,
    created_at: new Date().toISOString(),
    created_by: userId,
    updated_at: new Date().toISOString(),
    updated_by: userId,
    request_type: incident.requestType ?? null,
    categories: incident.categories ?? [],
    channel: incident.channel ?? null,
    requester_contact_id: incident.requesterContactId ?? null,
    evolution: incident.evolution ?? null,
  }
}

// ─── Ciclos (playbook de OE) ───────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function dbCycleToStore(r: any): ProjectCycle {
  return {
    id: r.id,
    projectId: r.project_id,
    number: r.number,
    startDate: r.start_date,
    endDate: r.end_date,
    status: r.status,
    planAcceptedAt: r.plan_accepted_at ?? undefined,
    planAcceptedBy: r.plan_accepted_by ?? undefined,
    billed: r.billed ?? undefined,
    allocation: r.allocation ?? undefined,
    contractRef: r.contract_ref ?? undefined,
    outcome: r.outcome ?? undefined,
    clientDecision: r.client_decision ?? undefined,
    closingNote: r.closing_note ?? undefined,
    closedAt: r.closed_at ?? undefined,
  }
}
