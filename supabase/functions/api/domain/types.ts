// GERADO por tools/sync-domain.ts — NÃO EDITAR. Origem: src/types/index.ts (sha256 7cc4f59f95159f5d8a823d99aa9f59812f2677b0d67bd08cd64b1616520cac79)
export type EntryType = 'task' | 'milestone' | 'meeting'
export type RiskFlag = 'none' | 'warning' | 'critical'
export type EntryStatus = 'pending' | 'todo' | 'in_progress' | 'validation' | 'done' | 'blocked' | 'overdue'
/** Tracking signal, always computed live (never read from the `status` column
 *  — see utils/signals.ts). Independent of and can coexist with EntryStatus. */
export type EntrySignal = 'overdue' | 'stalled' | 'blocked'
export type ProjectStatus = 'backlog' | 'planning' | 'in_progress' | 'done'
/** frente = projeto no modelo do playbook de OE (diagnóstico + ciclos); diagnostico_conta = entrada de conta herdada. */
export type ProjectType = 'nova_conta' | 'novo_projeto' | 'frente' | 'diagnostico_conta'
export type AppLanguage = 'pt' | 'en' | 'es'
export type DateFormat = 'DD/MM/YYYY' | 'MM/DD/YYYY'
export type Workdays = 'mon-fri' | 'mon-sat'
export type Probability = 'low' | 'medium' | 'high'
export type Impact = 'low' | 'medium' | 'high'
export type DelayResponsibility = 'internal' | 'client_business' | 'client_it' | 'client_provider'
export type DelayType = 'execution' | 'definition' | 'planning'

export interface EntryComment {
  id: string
  author: string
  text: string
  createdAt: string
  /** Quem escreveu (perfil). Ausente em comentários antigos: qualquer um pode editá-los. */
  authorId?: string
  authorAvatar?: string
  /** Resposta a outro comentário (um nível: respostas de respostas ficam na cadeia do comentário original). */
  parentId?: string
  /** Preenchido quando o texto foi editado. */
  updatedAt?: string
}

export interface Link {
  id: string
  label: string
  url: string
}

export interface EntryOwner {
  id: string
  type: 'member' | 'text' | 'contact'
  memberId?: string
  contactId?: string
  name: string
  role?: string
  /** Assignment kind on an Entry — executor (required) vs validador (optional).
   *  Unrelated to `role` above, which is a free-text job title. */
  kind?: 'executor' | 'validator'
}

export interface Entry {
  id: string
  type: EntryType
  name: string
  description?: string
  /** Set only on a standalone task (no project/incident) — the clients it's
   *  optionally scoped to (one or more). Always empty for project- or incident-owned entries. */
  clientIds?: string[]
  /** Legacy singular — mirrors clientIds[0]. See utils/entryClients.ts. */
  clientId?: string
  responsible: string
  dependsOn: string[]
  isCritical: boolean
  plannedStart?: string
  plannedEnd?: string
  baselineStart?: string
  baselineEnd?: string
  plannedDate?: string
  baselineDate?: string
  actualStart?: string
  actualEnd?: string
  durationDays?: number
  durationHours?: number
  riskFlag: RiskFlag
  status: EntryStatus
  statusOverride?: boolean
  responsibleMemberId?: string
  responsibleMode?: 'member' | 'free'
  owners?: EntryOwner[]
  hiddenFromPlan?: boolean
  /** Tarefa de projeto cujos links e arquivos alimentam a aba Documentação (do projeto e do cliente). */
  isDocumentation?: boolean
  /** Ciclo (sprint) do projeto a que a tarefa pertence. A tarefa começa e termina dentro dele. */
  cycleId?: string
  subtasks: Entry[]
  comments: EntryComment[]
  links: Link[]
  order: number
  parentEntryId?: string
  createdAt?: string
  updatedAt?: string
  createdById?: string
  updatedById?: string
  /** Last time something that counts as real activity happened on this entry
   *  (status/owner/date/description change, or a comment) — set explicitly by
   *  the store actions that represent that activity, never by a blanket
   *  "any write" trigger. Powers the "parado" (stalled) signal. */
  lastActivityAt?: string
  /** Preenchido só em tarefa cancelada (que fica fora de projetos/incidentes/tarefas soltas, na lista de canceladas). */
  cancellation?: EntryCancellation
}

/** Por que, quando, por quem e de que etapa a tarefa foi cancelada. */
export interface EntryCancellation {
  at: string
  byId?: string
  reason: string
  note?: string
  /** Etapa que a tarefa tinha ao ser cancelada — para onde ela volta ao restaurar "para a original". */
  fromStatus: EntryStatus
}

/** Tarefa cancelada + onde ela morava (para voltar ao mesmo lugar). */
export interface CancelledTask {
  entry: Entry
  projectId?: string
  phaseId?: string
  incidentId?: string
}

/** Saúde de uma frente (fase) no report: escolhida por quem acompanha, não calculada. */
export type PhaseHealth = 'green' | 'yellow' | 'red'
export type PhaseSituation = 'in_production' | 'in_development' | 'in_validation' | 'waiting_client' | 'waiting_third_party' | 'out_of_scope'
/** Quem precisa agir: a Ploomes, o cliente ou um terceiro. */
export type PhaseSide = 'ploomes' | 'client' | 'third_party'

/** Retrato da frente para o status report. Tudo opcional: fase sem preenchimento não aparece em "Status por frente". */
export interface PhaseStatusInfo {
  health?: PhaseHealth
  situation?: PhaseSituation
  /** Uma linha. */
  summary?: string
  nextStep?: string
  /** Na ordem em que a vez passa: ['ploomes','client'] = "Ploomes, depois Cliente". */
  withWhom?: PhaseSide[]
  updatedAt?: string
  updatedBy?: string
}

export interface Phase {
  id: string
  name: string
  order: number
  entries: Entry[]
  statusInfo?: PhaseStatusInfo
  /** Hidden bucket phase, auto-created per project to hold tasks that are
   *  hiddenFromPlan and have no real phase — never shown in phase pickers. */
  isUnassigned?: boolean
}

export interface ActionTask {
  id: string
  description: string
  responsible?: string
  dueDate?: string
  done: boolean
}

export interface Risk {
  id: string
  description: string
  probability: Probability
  impact: Impact
  score: number
  status: string
  owner: string
  dueDate?: string
  linkedEntryIds: string[]
  actionTasks: ActionTask[]
}

/** Modelo de report: seções, opções, ordem e frentes salvas com um nome, compartilhado por quem acessa o projeto. */
export interface ReportModel {
  id: string
  name: string
  /** ReportConfig (utils/statusReport) sem o comentário do período. */
  config: Record<string, unknown>
  createdAt: string
  updatedAt: string
  createdBy?: string
}

export interface ReportLink {
  id: string
  storagePath: string
  label: string
  generatedAt: string
  createdBy?: string
  /** Comentário do período escrito ao gerar o link. */
  comment?: string
  /** Set client-side from the storage path — never persisted. */
  url?: string
}

export interface DelayLogEntry {
  id: string
  date: string
  entryId: string
  entryName: string
  days: number
  responsibility: DelayResponsibility
  type: DelayType
  description: string
  comments: string
  triggeredBy: 'manual' | 'cascade'
}

export interface TeamMember {
  id: string
  name: string
  role: string
  email?: string
  userId?: string
}

export interface DiaryComment {
  id: string
  author: string
  text: string
  createdAt: string
}

export interface FileAttachment {
  id: string
  name: string
  url: string
  size?: number
  uploadedAt: string
  uploadedBy?: string
}

export type OpenPointStatus = 'open' | 'resolved'
export type OpenPointPriority = 'low' | 'medium' | 'high'
/** Tipo do ponto: o que ele representa para o andamento. */
export type OpenPointKind = 'blocker' | 'decision' | 'info'

export interface OpenPoint {
  id: string
  title: string
  description?: string
  status: OpenPointStatus
  priority: OpenPointPriority
  responsible?: string
  dueDate?: string
  resolvedAt?: string
  resolvedBy?: string
  resolution?: string
  linkedEntryId?: string
  /** Frente (fase) a que o ponto pertence. */
  linkedPhaseId?: string
  /** Organização que precisa agir (a pessoa está em `responsible`). */
  side?: PhaseSide
  kind?: OpenPointKind
  comments: DiaryComment[]
  attachments: FileAttachment[]
  createdAt: string
  createdBy?: string
}

export interface MeetingItem {
  id: string
  text: string
  done: boolean
  type: 'action' | 'decision' | 'info'
  responsible?: string
  dueDate?: string
  promotedToOpenPointId?: string
  promotedToEntryId?: string
}

export interface MeetingLog {
  id: string
  title: string
  date: string
  participants: EntryOwner[]
  notes?: string
  items: MeetingItem[]
  comments: DiaryComment[]
  attachments: FileAttachment[]
  createdAt: string
  createdBy?: string
}

export type HistoryEventType =
  | 'project_created'
  | 'name_changed'
  | 'status_changed'
  | 'baseline_set'
  | 'risk_added'
  | 'delay_logged'
  | 'member_added'
  | 'meeting_held'
  | 'open_point_resolved'
  | 'note'

export interface HistoryEntry {
  id: string
  event: HistoryEventType
  title: string
  detail?: string
  linkedId?: string
  linkedType?: 'entry' | 'risk' | 'meeting' | 'open_point'
  isManualNote?: boolean
  comments: DiaryComment[]
  createdAt: string
  createdBy?: string
}

/** Grupo de clientes (2 ou mais): a página do grupo compila o que é dos clientes membros. */
export interface ClientGroup {
  id: string
  name: string
  clientIds: string[]
  /** Contatos colocados direto no grupo (ligados a todos os clientes membros). */
  contactIds: string[]
  createdAt?: string
}

export interface ClientContact {
  id: string
  name: string
  role?: string
  email?: string
  phone?: string
  /** Contacts are a shared base — the same person can be linked to more than
   *  one client, and is also pickable as an EntryOwner{type:'contact'}. */
  clientIds: string[]
  createdAt?: string
}

export interface ClientCsAssignment {
  id: string
  owner: EntryOwner
  assignedAt: string
  note?: string
}

export type ClientStatus = 'pre_venda' | 'implantacao' | 'sustentacao_novos_projetos'

export interface Client {
  id: string
  name: string
  country?: string
  ploomesLink?: string
  notes?: string
  status: ClientStatus
  owners: EntryOwner[]
  csHistory: ClientCsAssignment[]
  createdAt: string
  archived?: boolean
  // ── Playbook de OE ──
  /** FDE dono da conta (perfil). Exatamente um por conta no modelo (R1). */
  fdeOwnerId?: string
  /** FDEs Operadores da conta (perfis). */
  fdeOperatorIds: string[]
  squadId?: string
  serviceFormat?: ServiceFormat
  slot?: ClientSlot
  modelSituation: ModelSituation
  /** Duração do ciclo em dias úteis (padrão 20). Muda no máximo uma vez (R10). */
  cycleDays: number
  cycleDaysChanged?: CycleDaysChange
  /** Meta de WAU (%). Padrão 65. */
  wauTarget: number
}

/** Formato de atendimento da conta (playbook 4.1). */
export type ServiceFormat = 'dupla_ciclo' | 'fde_sustentacao' | 'operador_sustentacao' | 'fora_modelo'
export type ClientSlot = '1/3' | '2/3' | '1'
/** Situação da conta no modelo durante a transição de 2027 (playbook 5.1). */
export type ModelSituation = 'fora_modelo' | 'em_diagnostico' | 'no_modelo'

export interface CycleDaysChange {
  from: number
  to: number
  at: string
  byId?: string
  reason: string
}

export interface Squad {
  id: string
  name: string
}

export type IncidentStatus = 'open' | 'in_progress' | 'waiting_on_client' | 'resolved' | 'closed'

/** Tipo da solicitação de sustentação (R3). */
export type RequestType = 'incidente' | 'ajuste' | 'evolucao'
export type RequestChannel = 'email' | 'whatsapp' | 'reuniao' | 'slack' | 'telefone' | 'outro'

/** Decisão do FDE sobre uma evolução (botão Evoluir). */
export interface IncidentEvolution {
  decision: 'new_project' | 'existing_project' | 'declined' | 'postponed'
  at: string
  byId?: string
  note?: string
  projectId?: string
  /** Só em "adiar": quando rever. */
  reviewAt?: string
}

export interface IncidentTimeLog {
  id: string
  incidentId: string
  userId?: string
  date: string
  hours: number
  note?: string
  createdAt: string
}

export interface Incident {
  id: string
  requestType?: RequestType
  categories: string[]
  channel?: RequestChannel
  requesterContactId?: string
  evolution?: IncidentEvolution
  title: string
  description?: string
  owner?: EntryOwner
  status: IncidentStatus
  statusChangedAt: string
  resolvedAt?: string
  priority: Probability
  impact: Impact
  deadline?: string
  clientIds: string[]
  projectIds: string[]
  stakeholders: EntryOwner[]
  entries: Entry[]
  openPoints: OpenPoint[]
  history: HistoryEntry[]
  createdAt: string
  createdBy?: string
}

export interface ProjectCharter {
  sponsor: string
  objectives: string
  scope: string
  outOfScope: string
  successCriteria: string
  constraints: string
  assumptions: string
  budget?: string
}

export interface Project {
  id: string
  name: string
  client: string          // deprecated free-text — derived from clientIds[0], kept for legacy consumers
  clientId?: string       // deprecated singular — derived from clientIds[0], kept for legacy consumers
  clientIds: string[]     // real source of truth — a project can have multiple linked clients
  type: ProjectType
  pm: string
  pmMemberId?: string
  color?: string
  archived?: boolean
  hidden?: boolean
  devLead?: string
  devLeadMemberId?: string
  devType?: 'integration' | 'application'
  devIntegration?: string
  language: AppLanguage
  status: ProjectStatus
  baselineSetAt?: string
  columnVisibility?: Record<string, boolean>
  csvColumnPrefs?: Record<string, boolean>
  reportPrefs?: { sections: Record<string, boolean>; planColumns: Record<string, boolean> }
  phases: Phase[]
  risks: Risk[]
  reportLinks: ReportLink[]
  reportModels?: ReportModel[]
  delayLog: DelayLogEntry[]
  team: TeamMember[]
  links: Link[]
  overview?: string
  charter?: ProjectCharter
  /** Documento do charter em Markdown (editor de blocos). É uma projeção do documento colaborativo: só é
   *  gravado por setProjectCharterDoc (nunca pela sincronização geral da linha do projeto). */
  charterDoc?: string
  proposalLink?: string
  dealLink?: string
  openPoints?: OpenPoint[]
  meetings?: MeetingLog[]
  history?: HistoryEntry[]
}

/** Sponsor ou champion do cliente no projeto (avaliadores do ciclo). */
export interface ProjectContact {
  projectId: string
  contactId: string
  role: 'sponsor' | 'champion'
  receivesSurvey: boolean
}

export type CycleStatus = 'planned' | 'in_progress' | 'closed'

/** Ciclo do playbook: uma janela de dias úteis dentro do projeto, como um sprint, independente das fases. */
export interface ProjectCycle {
  id: string
  projectId: string
  number: number
  startDate: string
  endDate: string
  status: CycleStatus
  planAcceptedAt?: string
  /** Contato do cliente que aprovou o plano. */
  planAcceptedBy?: string
  billed?: boolean
  allocation?: string
  contractRef?: string
  outcome?: 'success' | 'failure'
  clientDecision?: 'renew' | 'reduce' | 'end'
  closingNote?: string
  closedAt?: string
}

// Template structures
export interface TemplateEntry {
  id: string
  type: EntryType
  name: string
  nameKey?: string  // i18n key resolved at project creation using project.language
  /** Vira tarefa de documentação ao criar o projeto (também detectada pelo nome: Documentação). */
  isDocumentation?: boolean
  responsible: string
  dependsOn: string[]
  durationDays?: number
  durationHours?: number
  order: number
  subtasks: TemplateEntry[]
}

export interface TemplatePhase {
  id: string
  name: string
  nameKey?: string  // i18n key resolved at project creation using project.language
  order: number
  entries: TemplateEntry[]
}

export interface ProjectTemplate {
  id: string
  name: string
  type: ProjectType
  phases: TemplatePhase[]
}

// Settings
export interface IncidentTemplate {
  id: string
  name: string
  priority: Probability
  impact: Probability
  taskTitles: string[]
  /** Descrição padrão do incidente (Markdown). Entra preenchida no formulário de novo incidente. */
  description?: string
}

export interface AppSettings {
  holidays: string[]                    // ISO date strings for calculations
  holidayNames: Record<string, string>  // ISO date → display name
  templates: ProjectTemplate[]
  templatesVersion?: number
  incidentTemplates: IncidentTemplate[]
  defaultLanguage: AppLanguage
  dateFormat: DateFormat
  workdays: Workdays
  /** Permite que um mesmo cliente participe de mais de um grupo de clientes (o banco confere). Padrão: não. */
  allowMultipleClientGroups?: boolean
  sidebarCollapsed?: boolean
}
