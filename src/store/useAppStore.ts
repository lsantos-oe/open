import { mergeHolidays } from '@/utils/holidaysSP'
import { taskLink } from '@/utils/notificationLinks'
import { isDocumentationName } from '@/utils/documentation'
import { CloseOutTarget, isClosingIncidentStatus, localTodayISO, openTasksOfIncident, openTasksOfProject } from '@/utils/closeOut'
import { normalizeEntryClients } from '@/utils/entryClients'
import { buildMirrorTask } from '@/utils/mirrorTask'
import { normalizeGroupName } from '@/utils/clientGroups'
import { MAX_REPORT_LINKS } from '@/utils/reportLinks'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { v4 as uuid } from 'uuid'
import i18n from '@/i18n'
import {
  Project, Phase, Entry, Risk, ActionTask, DelayLogEntry, TeamMember, Link, EntryComment,
  AppSettings, ProjectTemplate, IncidentTemplate, AppLanguage, EntryStatus, RiskFlag, Workdays,
  OpenPoint, MeetingLog, MeetingItem, HistoryEntry, HistoryEventType, DiaryComment, FileAttachment,
  Client, ClientContact, ClientGroup, ClientCsAssignment, ClientStatus,
  Incident, IncidentStatus, EntryOwner, ReportLink, CancelledTask, PhaseStatusInfo, ReportModel,
  Squad, ProjectCycle, ProjectContact, IncidentTimeLog, IncidentEvolution, RequestType, RequestChannel,
} from '@/types'
import { applyDateChange } from '@/utils/dateEngine'
import { applyIsCritical } from '@/utils/criticalPath'
import { workdaysBetween, parseHolidays, addWorkdays, toISODate } from '@/utils/businessDays'
import { DOC_FIELDS, DocFieldKind, docIdFor } from '@/utils/docFields'
import { applyAutoStatus, computeBaselineFields } from '@/utils/statusCalc'
import { parseISO } from 'date-fns'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/stores/useAuthStore'
import { useToastStore } from '@/stores/useToastStore'
import {
  dbProjectToStore,
  storeProjectToDb,
  storeEntryToDb,
  storeRiskToDb,
  dbReportLinkToStore,
  dbReportModelToStore,
  phaseStatusToDb,
  storeDelayLogToDb,
  dbClientToStore,
  storeClientToDb,
  storeClientContactToDb,
  dbClientContactToStore,
  storeCsAssignmentToDb,
  dbIncidentToStore,
  storeIncidentToDb,
  dbEntryToStorePartial,
  dbCycleToStore,
} from '@/utils/dbConversions'
import type { DbProjectFull, DbProfile, DbInvitedUser, DbNotification, DbComment, DbEntry, UserRole, UserFunction, DbSquadMember } from '@/types/database'
import type { DbIncidentFull } from '@/utils/dbConversions'

export type DiaryScope = { type: 'project'; id: string } | { type: 'incident'; id: string }

/** Onde mora o registro de um campo-documento: `id` é o do próprio registro; o resto localiza o pai na memória. */
export interface DocFieldRef {
  id: string
  /** open_points e history: o projeto/incidente a que pertencem. */
  scope?: DiaryScope
  /** meeting_logs: o projeto. */
  projectId?: string
}

/** Onde a tarefa dos comentários vive: define o project_id gravado e qual linha recebe a atividade nova. */
export type CommentScope = { type: 'project'; projectId: string } | { type: 'incident'; incidentId: string } | { type: 'standalone' }

const TEMPLATES_VERSION = 2
/** Fase onde ficam os marcos e tarefas de rito de cada ciclo (plano aprovado, documento de avanço, fechamento). */
export const CYCLE_PHASE_NAME = 'Ciclos'

// ─── default templates ───────────────────────────────────────────────────────

const tplEntry = (id: string, type: 'task' | 'milestone' | 'meeting', name: string, order: number, extra: Partial<ProjectTemplate['phases'][number]['entries'][number]> = {}) =>
  ({ id, type, name, responsible: 'FDE', dependsOn: [], order, subtasks: [], ...(type === 'task' ? { durationDays: 2 } : {}), ...extra })

/** Templates do playbook de OE (dez/2026). Sem nameKey: ficam em português, como o playbook. */
const PLAYBOOK_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'frente',
    name: 'Frente (playbook OE)',
    type: 'frente',
    phases: [
      {
        id: 'fr-p1', name: 'Diagnóstico', order: 0,
        entries: [
          tplEntry('fr-e1', 'task', 'Problema com evidência (onde a operação perde, com número)', 0, { durationDays: 3 }),
          tplEntry('fr-e2', 'task', 'Indicadores de valor (1 a 3, com linha de base e alvo)', 1, { dependsOn: ['fr-e1'] }),
          tplEntry('fr-e3', 'task', 'Escopo item a item e critério de pronto', 2, { dependsOn: ['fr-e1'], durationDays: 3 }),
          tplEntry('fr-e4', 'task', 'Avaliadores: patrocinador e champions', 3),
          tplEntry('fr-e5', 'milestone', 'Aceite do cliente (problema, indicadores, escopo e avaliadores)', 4, { dependsOn: ['fr-e2', 'fr-e3', 'fr-e4'] }),
        ],
      },
      {
        id: 'fr-p2', name: 'Construção', order: 1,
        entries: [
          tplEntry('fr-e6', 'task', 'Configuração e automações', 0, { responsible: 'FDE Operador', dependsOn: ['fr-e5'], durationDays: 5 }),
          tplEntry('fr-e7', 'task', 'Testes', 1, { responsible: 'FDE Operador', dependsOn: ['fr-e6'], durationDays: 2 }),
          tplEntry('fr-e8', 'task', 'Treinamento dos usuários-chave', 2, { dependsOn: ['fr-e7'] }),
          tplEntry('fr-e9', 'task', 'Documentação da conta', 3, { isDocumentation: true, responsible: 'FDE Operador', dependsOn: ['fr-e7'] }),
        ],
      },
    ],
  },
  {
    id: 'diagnostico_conta',
    name: 'Diagnóstico de conta (conta herdada)',
    type: 'diagnostico_conta',
    phases: [
      {
        id: 'dc-p1', name: 'As cinco perguntas', order: 0,
        entries: [
          tplEntry('dc-e1', 'task', 'O que existe: configurado, integrado, em uso e documentado', 0, { durationDays: 3 }),
          tplEntry('dc-e2', 'task', 'O que foi combinado: contrato, escopos abertos, propostas, o que é cobrado', 1),
          tplEntry('dc-e3', 'task', 'Como a conta está: uso, incidentes, satisfação e riscos', 2),
          tplEntry('dc-e4', 'task', 'Quem decide: patrocinador, pontos focais e quem aprova escopo', 3, { durationDays: 1 }),
          tplEntry('dc-e5', 'task', 'Onde está o próximo ganho: oportunidades para um primeiro ciclo', 4, { dependsOn: ['dc-e1', 'dc-e2', 'dc-e3', 'dc-e4'] }),
        ],
      },
      {
        id: 'dc-p2', name: 'Saídas', order: 1,
        entries: [
          tplEntry('dc-e6', 'task', 'Primeira versão da documentação da conta', 0, { isDocumentation: true, dependsOn: ['dc-e1'], durationDays: 3 }),
          tplEntry('dc-e7', 'milestone', 'Proposta de formato de atendimento', 1, { dependsOn: ['dc-e5'] }),
        ],
      },
    ],
  },
]

const DEFAULT_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'nova_conta',
    name: 'Nova Conta',
    type: 'nova_conta',
    phases: [
      {
        id: 'p1', nameKey: 'tpl.nc.p1', name: 'Kickoff & Planejamento', order: 0,
        entries: [
          { id: 'e1', type: 'meeting', nameKey: 'tpl.nc.e1', name: 'Reunião de Kickoff', responsible: 'PM', dependsOn: [], order: 0, durationHours: 2, subtasks: [] },
          { id: 'e2', type: 'task', nameKey: 'tpl.nc.e2', name: 'Levantamento de requisitos', responsible: 'PM', dependsOn: ['e1'], durationDays: 5, order: 1, subtasks: [] },
          { id: 'e3', type: 'milestone', nameKey: 'tpl.nc.e3', name: 'Aprovação do escopo', responsible: 'PM', dependsOn: ['e2'], order: 2, subtasks: [] },
        ],
      },
      {
        id: 'p2', nameKey: 'tpl.nc.p2', name: 'Configuração', order: 1,
        entries: [
          { id: 'e4', type: 'task', nameKey: 'tpl.nc.e4', name: 'Configuração base do CRM', responsible: 'Dev', dependsOn: ['e3'], durationDays: 10, order: 0, subtasks: [] },
          { id: 'e5', type: 'task', nameKey: 'tpl.nc.e5', name: 'Importação de dados', responsible: 'Dev', dependsOn: ['e4'], durationDays: 5, order: 1, subtasks: [] },
          { id: 'e6', type: 'task', nameKey: 'tpl.nc.e6', name: 'Parametrização de workflows', responsible: 'Dev', dependsOn: ['e4'], durationDays: 8, order: 2, subtasks: [] },
        ],
      },
      {
        id: 'p3', nameKey: 'tpl.nc.p3', name: 'Treinamento & Homologação', order: 2,
        entries: [
          { id: 'e7', type: 'task', nameKey: 'tpl.nc.e7', name: 'Treinamento da equipe', responsible: 'PM', dependsOn: ['e5', 'e6'], durationDays: 3, order: 0, subtasks: [] },
          { id: 'e8', type: 'task', nameKey: 'tpl.nc.e8', name: 'Homologação pelo cliente', responsible: 'Cliente', dependsOn: ['e7'], durationDays: 5, order: 1, subtasks: [] },
          { id: 'e9', type: 'milestone', nameKey: 'tpl.nc.e9', name: 'Go-live', responsible: 'PM', dependsOn: ['e8'], order: 2, subtasks: [] },
        ],
      },
    ],
  },
  {
    id: 'novo_projeto',
    name: 'Novo Projeto',
    type: 'novo_projeto',
    phases: [
      {
        id: 'pp1', nameKey: 'tpl.np.p1', name: 'Planejamento', order: 0,
        entries: [
          { id: 'pe1', type: 'task', nameKey: 'tpl.np.e1', name: 'Levantamento de requisitos', responsible: 'Cliente', dependsOn: [], durationDays: 5, order: 0, subtasks: [] },
          { id: 'pe2', type: 'task', nameKey: 'tpl.np.e2', name: 'Análise de requisitos e arquitetura', responsible: 'OE', dependsOn: ['pe1'], durationDays: 5, order: 1, subtasks: [] },
          { id: 'pe3', type: 'milestone', nameKey: 'tpl.np.e3', name: 'Aprovação do escopo/arquitetura', responsible: 'Cliente', dependsOn: ['pe2'], order: 2, subtasks: [] },
          { id: 'pe4', type: 'task', nameKey: 'tpl.np.e4', name: 'Elaboração da proposta', responsible: 'OE', dependsOn: ['pe3'], durationDays: 3, order: 3, subtasks: [] },
          { id: 'pe5', type: 'milestone', nameKey: 'tpl.np.e5', name: 'Aprovação da proposta', responsible: 'Cliente', dependsOn: ['pe4'], order: 4, subtasks: [] },
        ],
      },
      {
        id: 'pp2', nameKey: 'tpl.np.p2', name: 'Desenvolvimento', order: 1,
        entries: [
          { id: 'pe6', type: 'task', nameKey: 'tpl.np.e6', name: 'Desenvolvimento/configurações', responsible: 'Dev', dependsOn: ['pe5'], durationDays: 15, order: 0, subtasks: [] },
          { id: 'pe7', type: 'task', nameKey: 'tpl.np.e7', name: 'Testes unitários + ajustes', responsible: 'Dev', dependsOn: ['pe5'], durationDays: 5, order: 1, subtasks: [] },
          { id: 'pe8', type: 'task', nameKey: 'tpl.np.e8', name: 'Testes integrados (UAT) + ajustes', responsible: 'Dev+Cliente', dependsOn: ['pe6', 'pe7'], durationDays: 5, order: 2, subtasks: [] },
        ],
      },
      {
        id: 'pp3', nameKey: 'tpl.np.p3', name: 'Entrega', order: 2,
        entries: [
          { id: 'pe9', type: 'task', nameKey: 'tpl.np.e9', name: 'Treinamento', responsible: 'OE', dependsOn: ['pe5'], durationDays: 3, order: 0, subtasks: [] },
          { id: 'pe10', type: 'task', nameKey: 'tpl.np.e10', name: 'Deploy', responsible: 'Dev', dependsOn: ['pe8'], durationDays: 2, order: 1, subtasks: [] },
          { id: 'pe11', type: 'task', nameKey: 'tpl.np.e11', name: 'Documentação', isDocumentation: true, responsible: 'OE', dependsOn: ['pe5'], durationDays: 3, order: 2, subtasks: [] },
          { id: 'pe12', type: 'milestone', nameKey: 'tpl.np.e12', name: 'Go live', responsible: 'OE', dependsOn: ['pe8', 'pe9', 'pe10', 'pe11'], order: 3, subtasks: [] },
        ],
      },
      {
        id: 'pp4', nameKey: 'tpl.np.p4', name: 'Estabilização', order: 3,
        entries: [
          { id: 'pe13', type: 'task', nameKey: 'tpl.np.e13', name: 'Operação Assistida', responsible: 'OE', dependsOn: ['pe12'], durationDays: 10, order: 0, subtasks: [] },
        ],
      },
    ],
  },
  ...PLAYBOOK_TEMPLATES,
]

// ─── store interface ─────────────────────────────────────────────────────────

interface AppStore {
  projects: Project[]
  projectsLoading: boolean
  projectSaving: boolean
  archivedProjects: Project[]
  archivedProjectsLoaded: boolean
  settings: AppSettings
  teamDirectory: DbProfile[]
  invitedUsers: DbInvitedUser[]
  notifications: DbNotification[]
  clients: Client[]
  clientsLoading: boolean
  archivedClients: Client[]
  archivedClientsLoaded: boolean
  contacts: ClientContact[]
  contactsLoading: boolean
  clientGroups: ClientGroup[]
  incidents: Incident[]
  incidentsLoading: boolean
  // Playbook de OE
  squads: Squad[]
  squadMembers: DbSquadMember[]
  projectCycles: ProjectCycle[]
  projectContacts: ProjectContact[]
  incidentTimeLogs: IncidentTimeLog[]

  // Load / archive
  loadProjects: () => Promise<void>
  loadSettings: () => Promise<void>
  loadArchivedProjects: () => Promise<void>
  loadTeamDirectory: () => Promise<void>
  loadInvitedUsers: () => Promise<void>
  loadClients: () => Promise<void>
  loadArchivedClients: () => Promise<void>
  loadContacts: () => Promise<void>
  loadClientGroups: () => Promise<void>
  archiveClient: (id: string) => Promise<void>
  unarchiveClient: (id: string) => Promise<void>
  loadIncidents: () => Promise<void>
  /** Squads, ciclos, sponsors/champions, horas de sustentação e templates do banco (playbook de OE). */
  loadPlaybook: () => Promise<void>
  loadTemplates: () => Promise<void>
  /** Devolve o id do squad criado (undefined se o banco recusou). */
  createSquad: (name: string) => Promise<string | undefined>
  renameSquad: (id: string, name: string) => Promise<void>
  /** Troca as contas de um squad. Cada conta tem um squad só: incluir aqui tira do squad anterior. */
  setSquadClients: (squadId: string, clientIds: string[]) => Promise<void>
  deleteSquad: (id: string) => Promise<void>
  /** Troca as pessoas de um squad, ou os squads de uma pessoa. Grava só a diferença. O banco só aceita de administradores. */
  setSquadPeople: (squadId: string, userIds: string[]) => Promise<void>
  setPersonSquads: (userId: string, squadIds: string[]) => Promise<void>
  updateProfileFunctions: (id: string, functions: UserFunction[]) => Promise<void>
  /** Abre um ciclo no projeto: janela de N dias úteis (N = duração do ciclo da conta) a partir de startDate,
   *  com os marcos e tarefas de rito do ciclo. Devolve o id do ciclo. */
  createCycle: (projectId: string, startDate: string) => string
  updateCycle: (id: string, patch: Partial<ProjectCycle>) => Promise<boolean>
  deleteCycle: (id: string) => void
  setProjectContact: (contact: ProjectContact) => void
  removeProjectContact: (projectId: string, contactId: string) => void
  addTimeLog: (log: Omit<IncidentTimeLog, 'id' | 'createdAt'>) => void
  deleteTimeLog: (id: string) => void
  /** Botão Evoluir: registra a decisão do FDE e, em "projeto novo", cria o projeto (tipo frente) ligado à solicitação. */
  evolveIncident: (incidentId: string, evolution: Omit<IncidentEvolution, 'at' | 'byId'>, newProject?: { name: string; pm: string; pmMemberId?: string }) => string | undefined

  // Users (Base de usuários)
  inviteUser: (data: { email: string; name?: string; role: UserRole }) => Promise<void>
  deleteInvite: (id: string) => Promise<void>
  updateProfileRole: (id: string, role: UserRole) => Promise<void>
  /** Líder da pessoa (aprova férias, folgas e créditos). O banco só aceita de administradores e barra ciclos. */
  updateProfileLeader: (id: string, leaderId: string | null) => Promise<void>
  /** Cargo da pessoa (texto livre; vazio limpa). O banco só aceita de administradores. */
  updateProfileJobTitle: (id: string, jobTitle: string) => Promise<void>
  setProfileActive: (id: string, active: boolean) => Promise<void>

  // Notifications
  loadNotifications: () => Promise<void>
  /** Mantém o sino atualizado ao vivo (Realtime). Idempotente por usuário. */
  subscribeNotifications: () => void
  unsubscribeNotifications: () => void
  markNotificationRead: (id: string) => Promise<void>
  markAllNotificationsRead: () => Promise<void>

  // Clients (Carteira)
  createClient: (data: { name: string; country?: string; ploomesLink?: string; notes?: string; status?: ClientStatus; owners?: EntryOwner[] }) => string
  updateClient: (id: string, patch: Partial<Client>) => void
  deleteClient: (id: string) => void
  // Contacts (shared base — Fase 8.7)
  createContact: (data: { name: string; role?: string; email?: string; phone?: string; clientIds?: string[] }) => string
  /** Igual a createContact, mas espera o banco gravar antes de devolver (para quem vai referenciar o contato em seguida). */
  createContactNow: (data: { name: string; role?: string; email?: string; phone?: string; clientIds?: string[] }) => Promise<ClientContact | null>
  updateContact: (id: string, patch: Partial<Omit<ClientContact, 'id' | 'clientIds'>>) => void
  deleteContact: (id: string) => void
  linkContactToClient: (contactId: string, clientId: string) => void
  unlinkContactFromClient: (contactId: string, clientId: string) => void
  // Grupos de clientes. As ações que mexem em membros/contatos esperam o banco (ele confere as regras e
  // materializa os vínculos de contato) e recarregam; devolvem false se o banco recusou (a mensagem vai num aviso).
  createClientGroup: (name: string, clientIds: string[]) => Promise<string | null>
  renameClientGroup: (id: string, name: string) => Promise<boolean>
  deleteClientGroup: (id: string) => Promise<boolean>
  addClientsToGroup: (groupId: string, clientIds: string[]) => Promise<boolean>
  removeClientFromGroup: (groupId: string, clientId: string) => Promise<boolean>
  addContactToGroup: (groupId: string, contactId: string) => Promise<boolean>
  removeContactFromGroup: (groupId: string, contactId: string) => Promise<boolean>
  /** Cria um contato novo já dentro do grupo (ligado a todos os clientes membros). */
  createContactInGroup: (groupId: string, data: { name: string; role?: string; email?: string; phone?: string }) => Promise<boolean>
  addCsAssignment: (clientId: string, assignment: Omit<ClientCsAssignment, 'id'>) => void
  updateCsAssignment: (clientId: string, assignmentId: string, patch: Partial<ClientCsAssignment>) => void
  removeCsAssignment: (clientId: string, assignmentId: string) => void

  // Incidents (Sustentação)
  createIncident: (data: { title: string; description?: string; owner?: EntryOwner; priority: 'low' | 'medium' | 'high'; impact: 'low' | 'medium' | 'high'; deadline?: string; clientIds?: string[]; projectIds?: string[]
    requestType?: RequestType; categories?: string[]; channel?: RequestChannel; requesterContactId?: string
    /** Cria junto a tarefa-espelho da resolução (mesmo prazo e responsável; sem responsável, quem está criando). */
    mirrorTask?: boolean }) => string
  updateIncident: (id: string, patch: Partial<Incident>) => void
  deleteIncident: (id: string) => void
  updateIncidentStatus: (id: string, status: IncidentStatus) => void
  renameIncident: (id: string, title: string) => void
  linkIncidentClient: (incidentId: string, clientId: string) => void
  unlinkIncidentClient: (incidentId: string, clientId: string) => void
  linkIncidentProject: (incidentId: string, projectId: string) => void
  unlinkIncidentProject: (incidentId: string, projectId: string) => void
  addIncidentStakeholder: (incidentId: string, owner: EntryOwner) => void
  removeIncidentStakeholder: (incidentId: string, ownerId: string) => void

  // Incident entries (Tasks) — flat, no phases/subtasks UI, but reuses the full Entry engine
  addIncidentEntry: (incidentId: string, entryData: Omit<Entry, 'id' | 'isCritical' | 'subtasks' | 'comments' | 'links'>) => void
  updateIncidentEntry: (incidentId: string, entryId: string, patch: Partial<Entry>) => void
  deleteIncidentEntry: (incidentId: string, entryId: string) => void
  updateIncidentEntryStatus: (incidentId: string, entryId: string, status: EntryStatus) => void
  changeIncidentEntryDate: (incidentId: string, entryId: string, field: 'plannedStart' | 'plannedEnd' | 'plannedDate' | 'actualStart' | 'actualEnd', value: string) => void

  // Standalone tasks — no project, no incident; optionally scoped to a client.
  // Only status/title/responsável are ever required (enforced in the UI, not here).
  standaloneTasks: Entry[]
  standaloneTasksLoaded: boolean
  loadStandaloneTasks: () => Promise<void>
  addStandaloneTask: (entryData: Omit<Entry, 'id' | 'isCritical' | 'subtasks' | 'comments' | 'links'>) => void
  updateStandaloneTask: (entryId: string, patch: Partial<Entry>) => void
  /** Projetos/incidentes que acabaram de ser concluídos/resolvidos e ainda têm tarefas abertas: o modal de
   *  encerramento (CloseOutModal) pergunta, um de cada vez, se as tarefas também devem ser concluídas. */
  closeOutQueue: CloseOutTarget[]
  enqueueCloseOut: (target: CloseOutTarget) => void
  dismissCloseOut: () => void
  /** Conclui as tarefas escolhidas (status Concluído, Fim real = hoje, no relógio de quem agiu) e tira o item da fila. */
  completeTasks: (target: CloseOutTarget, entryIds: string[]) => void
  deleteStandaloneTask: (entryId: string) => void
  /** Tarefas canceladas: ficam fora de projetos/incidentes/tarefas soltas (e dos números), inteiras, até serem restauradas. */
  cancelledTasks: CancelledTask[]
  cancelledTasksLoaded: boolean
  loadCancelledTasks: () => Promise<void>
  /** Cancela tarefas (linhas próprias; subtarefas vão junto da tarefa-mãe). Devolve quantas foram canceladas. */
  cancelTasks: (entryIds: string[], reason: string, note?: string) => number
  /** Restaura canceladas: para a etapa em que estavam ('original') ou para a etapa escolhida. */
  restoreTasks: (entryIds: string[], target: 'original' | EntryStatus) => void
  updateStandaloneTaskStatus: (entryId: string, status: EntryStatus) => void
  changeStandaloneTaskDate: (entryId: string, field: 'plannedStart' | 'plannedEnd' | 'plannedDate' | 'actualStart' | 'actualEnd', value: string) => void

  archiveProject: (id: string) => Promise<void>
  unarchiveProject: (id: string) => Promise<void>
  hideProject: (id: string) => Promise<void>

  // Projects
  /** `blank: true` cria o projeto vazio — sem fases, tarefas nem cronograma (não aplica o template do tipo). */
  createProject: (data: Omit<Project, 'id' | 'phases' | 'risks' | 'reportLinks' | 'delayLog' | 'team' | 'links' | 'status' | 'client' | 'clientId' | 'clientIds'> & { clientIds?: string[]; blank?: boolean }) => string
  duplicateProject: (source: Project, overrides: { name: string; clientIds: string[]; pm: string; pmMemberId?: string; language: AppLanguage; devLead?: string; devLeadMemberId?: string; devType?: 'integration' | 'application'; devIntegration?: string }) => string
  updateProject: (id: string, patch: Partial<Project>) => void
  /** Grava a projeção em Markdown do documento do charter (atualização direcionada, só essa coluna). */
  setProjectCharterDoc: (id: string, markdown: string) => Promise<void>
  /** Substitui o documento do charter por um Markdown vindo de fora (importação): grava a coluna E descarta o
   *  estado colaborativo, para que editores abertos recarreguem e o próximo a abrir recomece do novo texto. */
  replaceProjectCharterDoc: (id: string, markdown: string) => Promise<void>
  /** Grava a projeção em Markdown de um campo-documento (editor colaborativo): atualiza a memória e chama
   *  collab_set_projection, a única forma de alterar a coluna enquanto o documento vivo existe. */
  setDocField: (kind: DocFieldKind, ref: DocFieldRef, markdown: string) => Promise<void>
  renameProject: (id: string, name: string) => void
  linkProjectClient: (projectId: string, clientId: string) => void
  unlinkProjectClient: (projectId: string, clientId: string) => void
  deleteProject: (id: string) => void
  importProject: (project: Project) => void

  // Phases
  addPhase: (projectId: string, name: string) => void
  updatePhase: (projectId: string, phaseId: string, patch: Partial<Phase>) => void
  /** Atualiza o retrato da frente para o status report (só o que vier em `patch`); registra quem e quando. */
  updatePhaseStatus: (projectId: string, phaseId: string, patch: Partial<PhaseStatusInfo>) => void
  deletePhase: (projectId: string, phaseId: string) => void
  reorderPhases: (projectId: string, phases: Phase[]) => void

  // Entries
  addEntry: (projectId: string, phaseId: string, entry: Omit<Entry, 'id' | 'isCritical' | 'comments' | 'links' | 'subtasks'>) => void
  /** Like addEntry, but for tasks with no phase (only valid when hiddenFromPlan) —
   *  creates/reuses the project's hidden "Sem fase" bucket phase. */
  addUnassignedEntry: (projectId: string, entry: Omit<Entry, 'id' | 'isCritical' | 'comments' | 'links' | 'subtasks'>) => void
  /** Moves an existing entry into the project's hidden "Sem fase" bucket phase. */
  moveEntryToUnassignedPhase: (projectId: string, fromPhaseId: string, entryId: string) => void
  addSubtask: (projectId: string, phaseId: string, parentId: string, entry: Omit<Entry, 'id' | 'isCritical' | 'comments' | 'links' | 'subtasks'>) => void
  updateEntry: (projectId: string, entryId: string, patch: Partial<Entry>) => void
  deleteEntry: (projectId: string, phaseId: string, entryId: string) => void
  moveEntryToPhase: (projectId: string, fromPhaseId: string, toPhaseId: string, entryId: string) => void
  reorderEntry: (projectId: string, fromPhaseId: string, toPhaseId: string, entryId: string, beforeEntryId: string | null) => void
  convertToSubtask: (projectId: string, phaseId: string, entryId: string, parentEntryId: string) => void
  promoteSubtaskToEntry: (projectId: string, phaseId: string, parentEntryId: string, subtaskId: string) => void
  updateEntryStatus: (projectId: string, entryId: string, status: EntryStatus) => void
  resetStatusOverride: (projectId: string, entryId: string) => void
  recalculateStatuses: (projectId: string) => void
  updateEntryRisk: (projectId: string, entryId: string, flag: RiskFlag) => void

  // Date changes (triggers cascade + delay log)
  changeEntryDate: (
    projectId: string,
    entryId: string,
    field: 'plannedStart' | 'plannedEnd' | 'plannedDate' | 'actualStart' | 'actualEnd',
    value: string,
    justification?: { description: string; responsibility: DelayLogEntry['responsibility']; type: DelayLogEntry['type'] },
  ) => void

  // Baseline
  setBaseline: (projectId: string) => void
  clearBaseline: (projectId: string) => void

  // Risks
  addRisk: (projectId: string, risk: Omit<Risk, 'id'>) => void
  updateRisk: (projectId: string, riskId: string, patch: Partial<Risk>) => void
  deleteRisk: (projectId: string, riskId: string) => void

  // Status report links (público, snapshot estático)
  /** Uploads `html` to the public status-reports bucket and records it as a
   *  report link. Pass `overwriteId` to re-upload onto an existing link's own
   *  path (URL stays the same); otherwise creates a new one — rejected once
   *  the project already has MAX_REPORT_LINKS links, since the cap is meant to force an
   *  explicit choice (call site should offer "sobrescrever" first). */
  generateReportLink: (projectId: string, html: string, label: string, overwriteId?: string, comment?: string) => Promise<void>
  /** Salva a configuração do report como modelo do projeto; com `overwriteId` atualiza o modelo existente. */
  saveReportModel: (projectId: string, name: string, config: Record<string, unknown>, overwriteId?: string) => Promise<ReportModel>
  deleteReportModel: (projectId: string, modelId: string) => Promise<void>
  deleteReportLink: (projectId: string, linkId: string) => void

  // Action Tasks (on risks)
  addActionTask: (projectId: string, riskId: string, task: Omit<ActionTask, 'id'>) => void
  updateActionTask: (projectId: string, riskId: string, taskId: string, patch: Partial<ActionTask>) => void
  toggleActionTask: (projectId: string, riskId: string, taskId: string) => void
  deleteActionTask: (projectId: string, riskId: string, taskId: string) => void

  // Manual delay log entry
  addDelayLogEntry: (projectId: string, entry: Omit<DelayLogEntry, 'id'>) => void
  updateDelayLogEntry: (projectId: string, entryId: string, patch: Partial<Omit<DelayLogEntry, 'id'>>) => void
  deleteDelayLogEntry: (projectId: string, entryId: string) => void

  // Column visibility
  setColumnVisibility: (projectId: string, visibility: Record<string, boolean>) => void

  // Team
  addTeamMember: (projectId: string, member: Omit<TeamMember, 'id'>) => void
  updateTeamMember: (projectId: string, memberId: string, patch: Partial<TeamMember>) => void
  removeTeamMember: (projectId: string, memberId: string) => void

  // Project links
  addProjectLink: (projectId: string, link: Omit<Link, 'id'>) => void
  removeProjectLink: (projectId: string, linkId: string) => void

  // Entry links
  addEntryLink: (projectId: string, entryId: string, link: Omit<Link, 'id'>) => void
  removeEntryLink: (projectId: string, entryId: string, linkId: string) => void

  // Comments
  addComment: (projectId: string, entryId: string, comment: Omit<EntryComment, 'id'>) => void
  removeComment: (projectId: string, entryId: string, commentId: string) => void
  /** Conversa da tarefa (projeto, incidente ou solta): comentar, responder (parentId), editar e apagar. */
  addEntryComment: (scope: CommentScope, entryId: string, input: { text: string; parentId?: string }) => void
  editEntryComment: (entryId: string, commentId: string, text: string) => void
  deleteEntryComment: (entryId: string, commentId: string) => void
  /** Mantém a conversa de uma tarefa aberta atualizada em tempo real (comentários de outras pessoas). Devolve o cancelamento. */
  subscribeEntryComments: (entryId: string) => () => void

  // Settings
  updateSettings: (patch: Partial<AppSettings>) => void
  updateTemplate: (template: ProjectTemplate) => void
  createIncidentTemplate: (data: Omit<IncidentTemplate, 'id'>) => string
  updateIncidentTemplate: (template: IncidentTemplate) => void
  deleteIncidentTemplate: (id: string) => void
  /** Acrescenta os feriados de São Paulo do ano. Lê o banco na hora para nunca apagar o que já está lá. Devolve quantos entraram, ou null se falhou. */
  importHolidays: (year: number) => Promise<number | null>
  addHoliday: (date: string, name?: string) => void
  removeHoliday: (date: string) => void

  // Diary — Open Points
  addOpenPoint: (scope: DiaryScope, op: Omit<OpenPoint, 'id' | 'comments' | 'attachments' | 'createdAt'>) => void
  updateOpenPoint: (scope: DiaryScope, opId: string, patch: Partial<OpenPoint>) => void
  /** Quem resolveu é sempre o usuário logado (resolved_by é uuid → profiles.id). */
  resolveOpenPoint: (scope: DiaryScope, opId: string, resolution: string) => void
  deleteOpenPoint: (scope: DiaryScope, opId: string) => void

  // Diary — Meetings
  addMeetingLog: (projectId: string, meeting: Omit<MeetingLog, 'id' | 'comments' | 'attachments' | 'createdAt'>) => void
  updateMeetingLog: (projectId: string, meetingId: string, patch: Partial<MeetingLog>) => void
  deleteMeetingLog: (projectId: string, meetingId: string) => void
  addMeetingItem: (projectId: string, meetingId: string, item: Omit<MeetingItem, 'id'>) => void
  updateMeetingItem: (projectId: string, meetingId: string, itemId: string, patch: Partial<MeetingItem>) => void
  deleteMeetingItem: (projectId: string, meetingId: string, itemId: string) => void

  // Diary — History
  addHistoryEntry: (scope: DiaryScope, entry: Omit<HistoryEntry, 'id' | 'comments' | 'createdAt'>) => void
  updateHistoryEntry: (scope: DiaryScope, entryId: string, patch: Partial<HistoryEntry>) => void
  deleteHistoryEntry: (scope: DiaryScope, entryId: string) => void

  // Diary — Comments (on open_points, meetings, history)
  addDiaryComment: (scope: DiaryScope, parentType: 'open_point' | 'meeting' | 'history', parentId: string, comment: Omit<DiaryComment, 'id' | 'createdAt'>) => void
  deleteDiaryComment: (scope: DiaryScope, parentType: 'open_point' | 'meeting' | 'history', parentId: string, commentId: string) => void

  // Diary — Attachments (local state only; storage handled by FileAttachments component)
  addDiaryAttachment: (scope: DiaryScope, parentType: 'open_point' | 'meeting', parentId: string, attachment: FileAttachment) => void
  removeDiaryAttachment: (scope: DiaryScope, parentType: 'open_point' | 'meeting', parentId: string, attachmentId: string) => void
}

// ─── local helpers ────────────────────────────────────────────────────────────

function mutateProject(projects: Project[], id: string, fn: (p: Project) => Project): Project[] {
  return projects.map((p) => (p.id === id ? fn(p) : p))
}

function mutateClient(clients: Client[], id: string, fn: (c: Client) => Client): Client[] {
  return clients.map((c) => (c.id === id ? fn(c) : c))
}

function mutateIncident(incidents: Incident[], id: string, fn: (i: Incident) => Incident): Incident[] {
  return incidents.map((i) => (i.id === id ? fn(i) : i))
}

function findEntryDeep(phases: Phase[], entryId: string): Entry | undefined {
  for (const phase of phases) {
    for (const entry of phase.entries) {
      if (entry.id === entryId) return entry
      const sub = entry.subtasks.find((s) => s.id === entryId)
      if (sub) return sub
    }
  }
}

function refreshCriticalPath(project: Project): Project {
  return { ...project, phases: applyIsCritical(project.phases) }
}

/** Tracking-upgrade side effects (see docs/FUNCTIONAL_OVERVIEW.md §Fundação) for
 *  any patch that changes an entry's status, regardless of which UI path
 *  produced it (status-cell click, Kanban drag, or the full edit modal's
 *  dropdown — all of these end up going through `updateEntry`/
 *  `updateEntryStatus`-family actions with a `status` field in the patch):
 *  - First transition into `in_progress` captures `actualStart` = today.
 *  - First transition into `done` captures `actualEnd` = today.
 *  - Leaving `done` (reopening) clears both, so the next completion
 *    recaptures real dates instead of keeping stale ones.
 *  Never overrides a date the caller explicitly set in the same patch (e.g. a
 *  manual correction) — only fills in what the patch left unspecified. */
function applyStatusTransitionDates(prev: Entry, patch: Partial<Entry>): Partial<Entry> {
  if (!patch.status || patch.status === prev.status) return {}
  const today = new Date().toISOString().split('T')[0]
  const extra: Partial<Entry> = {}
  if (patch.status === 'in_progress' && !prev.actualStart && patch.actualStart === undefined) extra.actualStart = today
  if (patch.status === 'done' && !prev.actualEnd && patch.actualEnd === undefined) extra.actualEnd = today
  if (prev.status === 'done' && patch.status !== 'done' && patch.actualStart === undefined && patch.actualEnd === undefined) {
    extra.actualStart = undefined
    extra.actualEnd = undefined
  }
  return extra
}

// ─── DB sync helpers ──────────────────────────────────────────────────────────

function getUserId(): string {
  const { user } = useAuthStore.getState()
  if (!user?.id) throw new Error('Usuário não autenticado')
  return user.id
}

let notificationsChannel: { userId: string; channel: ReturnType<typeof supabase.channel> } | null = null

/** Fire-and-forget: creates a notification row for another user. Never notifies yourself. */
function notifyUser(userId: string, message: string, link?: string): void {
  const { user } = useAuthStore.getState()
  if (!userId || userId === user?.id) return
  supabase.from('notifications').insert({ user_id: userId, message, link: link ?? null }).then(({ error }) => {
    if (error) console.error('Falha ao criar notificação:', error.message)
  })
}

/** Notifies the entry's Validador the moment a task enters the "Validação/Teste" stage —
 *  only fires on the transition into it, not on every subsequent save while it sits there. */
function notifyValidatorOnValidationEntry(
  prevStatus: EntryStatus | undefined, nextStatus: EntryStatus | undefined,
  owners: EntryOwner[] | undefined, entryName: string, link: string,
): void {
  if (nextStatus !== 'validation' || prevStatus === 'validation') return
  const validator = owners?.find((o) => o.kind === 'validator' && o.memberId)
  if (validator?.memberId) notifyUser(validator.memberId, `Tarefa "${entryName}" está pronta para validação`, link)
}

/** Notifies a client's current CS (latest csHistory assignment) and its Owners —
 *  used when a project linked to that client gets a phase created/renamed. */
function notifyClientCsAndOwners(clients: Client[], clientId: string | undefined, message: string, link: string): void {
  if (!clientId) return
  const client = clients.find((c) => c.id === clientId)
  if (!client) return
  const notified = new Set<string>()
  for (const owner of client.owners) {
    if (owner.memberId && !notified.has(owner.memberId)) {
      notified.add(owner.memberId)
      notifyUser(owner.memberId, message, link)
    }
  }
  if (client.csHistory.length > 0) {
    const currentCs = [...client.csHistory].sort((a, b) => b.assignedAt.localeCompare(a.assignedAt))[0]
    if (currentCs.owner.memberId && !notified.has(currentCs.owner.memberId)) {
      notifyUser(currentCs.owner.memberId, message, link)
    }
  }
}

/** Notifies newly-added `type: 'member'` owners that weren't in the previous owner list. */
function notifyNewOwners(prevOwners: EntryOwner[] | undefined, nextOwners: EntryOwner[] | undefined, message: string, link: string): void {
  if (!nextOwners) return
  const prevMemberIds = new Set((prevOwners ?? []).filter((o) => o.type === 'member' && o.memberId).map((o) => o.memberId))
  for (const owner of nextOwners) {
    if (owner.type === 'member' && owner.memberId && !prevMemberIds.has(owner.memberId)) {
      notifyUser(owner.memberId, message, link)
    }
  }
}

/** Raw `history` table insert — split out of addHistoryEntry() so callers that need the
 *  parent row (e.g. a just-created project) to exist first can await it in sequence instead
 *  of racing it, which previously could trip `history_project_id_fkey` if the parent insert
 *  hadn't committed yet. */
async function insertHistoryRow(scope: DiaryScope, entry: HistoryEntry): Promise<void> {
  const authUser = useAuthStore.getState().user
  const { error } = await supabase.from('history').insert({
    id: entry.id,
    project_id: scope.type === 'project' ? scope.id : null,
    incident_id: scope.type === 'incident' ? scope.id : null,
    type: entry.isManualNote ? 'manual' : 'auto',
    event: entry.event,
    title: entry.title,
    detail: entry.detail ?? null,
    linked_id: entry.linkedId ?? null,
    linked_type: entry.linkedType ?? null,
    author_id: authUser?.id ?? null,
    author_name: authUser?.user_metadata?.full_name ?? authUser?.email ?? null,
    author_avatar: authUser?.user_metadata?.avatar_url ?? null,
    date: entry.createdAt,
  })
  if (error) throw new Error(error.message)
}

/**
 * Fire-and-forget async DB call.
 * On error: optionally reverts local state, then shows toast.
 */
function sync(fn: () => Promise<void>, revert?: () => void): void {
  fn().catch((err) => {
    revert?.()
    useToastStore.getState().addToast(
      err instanceof Error ? err.message : 'Erro ao salvar'
    )
  })
}

/** Aplica `fn` à tarefa (ou subtarefa) com este id, onde quer que ela esteja: projetos, incidentes ou tarefas soltas. */
function mapEntryEverywhere(
  state: { projects: Project[]; incidents: Incident[]; standaloneTasks: Entry[] },
  entryId: string,
  fn: (e: Entry) => Entry,
): { projects: Project[]; incidents: Incident[]; standaloneTasks: Entry[] } {
  const onEntry = (e: Entry): Entry => {
    if (e.id === entryId) return fn(e)
    if (!e.subtasks.some((sub) => sub.id === entryId)) return e
    return { ...e, subtasks: e.subtasks.map((sub) => (sub.id === entryId ? fn(sub) : sub)) }
  }
  return {
    projects: state.projects.map((p) => (p.phases.some((ph) => ph.entries.some((e) => e.id === entryId || e.subtasks.some((s) => s.id === entryId)))
      ? { ...p, phases: p.phases.map((ph) => ({ ...ph, entries: ph.entries.map(onEntry) })) }
      : p)),
    incidents: state.incidents.map((i) => (i.entries.some((e) => e.id === entryId || e.subtasks.some((s) => s.id === entryId)) ? { ...i, entries: i.entries.map(onEntry) } : i)),
    standaloneTasks: state.standaloneTasks.some((e) => e.id === entryId || e.subtasks.some((s) => s.id === entryId)) ? state.standaloneTasks.map(onEntry) : state.standaloneTasks,
  }
}

/** Remove o comentário e as respostas dele. */
const withoutThread = (comments: EntryComment[], commentId: string) => comments.filter((c) => c.id !== commentId && c.parentId !== commentId)

/** Comentário vindo do Realtime (linha da tabela comments) → formato do store. */
function dbCommentToStore(c: DbComment): EntryComment {
  return {
    id: c.id, author: c.author_name ?? 'Anônimo', text: c.text, createdAt: c.created_at ?? new Date().toISOString(),
    authorId: c.author_id ?? undefined, authorAvatar: c.author_avatar ?? undefined, parentId: c.parent_id ?? undefined, updatedAt: c.updated_at ?? undefined,
  }
}

/** Descarta o documento colaborativo de um campo antes de uma gravação que vem de fora do editor (IA, importação,
 *  formulário). Sem isso, collab_guard_projection descartaria a gravação enquanto o documento vivo existir. */
/** Inclui e remove pessoas de squads. A tela muda na hora; se o banco recusar, relê a lista para mostrar o que valeu. */
async function saveSquadMembers(add: DbSquadMember[], remove: DbSquadMember[]): Promise<void> {
  if (!add.length && !remove.length) return
  const same = (a: DbSquadMember, b: DbSquadMember) => a.squad_id === b.squad_id && a.user_id === b.user_id
  useAppStore.setState((s) => ({
    squadMembers: [...s.squadMembers.filter((m) => !remove.some((r) => same(m, r)) && !add.some((a) => same(m, a))), ...add],
  }))
  const results = await Promise.all([
    ...(add.length ? [supabase.from('squad_members').upsert(add, { onConflict: 'squad_id,user_id', ignoreDuplicates: true })] : []),
    ...remove.map((r) => supabase.from('squad_members').delete().eq('squad_id', r.squad_id).eq('user_id', r.user_id)),
  ])
  const error = results.find((r) => r.error)?.error
  if (!error) return
  useToastStore.getState().addToast(error.message)
  const { data } = await supabase.from('squad_members').select('squad_id, user_id')
  useAppStore.setState({ squadMembers: (data ?? []) as DbSquadMember[] })
}

async function resetCollabDoc(kind: DocFieldKind, id: string): Promise<void> {
  const { error } = await supabase.rpc('collab_reset', { p_doc: docIdFor(kind, id) })
  if (error) throw new Error(error.message)
}

async function dbSyncProjectRow(project: Project, userId: string): Promise<void> {
  const flat = storeProjectToDb(project, userId)
  const { created_at, created_by, ...updateFields } = flat.project
  const { error } = await supabase
    .from('projects')
    .update({ ...updateFields, updated_at: new Date().toISOString(), updated_by: userId })
    .eq('id', project.id)
  if (error) throw new Error(error.message)
}

async function dbSyncEntry(project: Project, entryId: string, userId: string): Promise<void> {
  for (const phase of project.phases) {
    const entry = phase.entries.find((e) => e.id === entryId)
    if (entry) {
      const row = storeEntryToDb(entry, phase.id, project.id, userId)
      const { created_at, created_by, ...updateFields } = row
      const { error } = await supabase
        .from('entries')
        .update({ ...updateFields, updated_at: new Date().toISOString() })
        .eq('id', entryId)
      if (error) throw new Error(error.message)
      return
    }
    const parentEntry = phase.entries.find((e) => e.subtasks.some((s) => s.id === entryId))
    if (parentEntry) {
      const row = storeEntryToDb(parentEntry, phase.id, project.id, userId)
      const { created_at, created_by, ...updateFields } = row
      const { error } = await supabase
        .from('entries')
        .update({ ...updateFields, updated_at: new Date().toISOString() })
        .eq('id', parentEntry.id)
      if (error) throw new Error(error.message)
      return
    }
  }
}

async function dbSyncAllEntries(project: Project, userId: string): Promise<void> {
  const rows = project.phases.flatMap((ph) =>
    ph.entries.map((e) => storeEntryToDb(e, ph.id, project.id, userId))
  )
  if (!rows.length) return
  const { error } = await supabase.from('entries').upsert(rows)
  if (error) throw new Error(error.message)
}

// ─── Incident entry sync helpers (mirror the project ones above, flat — no phases) ──

function refreshIncidentCriticalPath(incident: Incident): Incident {
  const [wrapped] = applyIsCritical([{ id: '_incident', name: '', order: 0, entries: incident.entries }])
  return { ...incident, entries: wrapped.entries }
}

async function dbSyncIncidentEntry(incident: Incident, entryId: string, userId: string): Promise<void> {
  const entry = incident.entries.find((e) => e.id === entryId)
  if (entry) {
    const row = storeEntryToDb(entry, null, null, userId, incident.id)
    const { created_at, created_by, ...updateFields } = row
    const { error } = await supabase.from('entries').update({ ...updateFields, updated_at: new Date().toISOString() }).eq('id', entryId)
    if (error) throw new Error(error.message)
    return
  }
  const parentEntry = incident.entries.find((e) => e.subtasks.some((s) => s.id === entryId))
  if (parentEntry) {
    const row = storeEntryToDb(parentEntry, null, null, userId, incident.id)
    const { created_at, created_by, ...updateFields } = row
    const { error } = await supabase.from('entries').update({ ...updateFields, updated_at: new Date().toISOString() }).eq('id', parentEntry.id)
    if (error) throw new Error(error.message)
  }
}

async function dbSyncAllIncidentEntries(incident: Incident, userId: string): Promise<void> {
  const rows = incident.entries.map((e) => storeEntryToDb(e, null, null, userId, incident.id))
  if (!rows.length) return
  const { error } = await supabase.from('entries').upsert(rows)
  if (error) throw new Error(error.message)
}

// ─── Standalone task sync helpers (mirror the incident ones — flat, no phases, no parent entity) ──

function refreshStandaloneCriticalPath(entries: Entry[]): Entry[] {
  const [wrapped] = applyIsCritical([{ id: '_standalone', name: '', order: 0, entries }])
  return wrapped.entries
}

async function dbSyncStandaloneEntry(entries: Entry[], entryId: string, userId: string): Promise<void> {
  const entry = entries.find((e) => e.id === entryId)
  if (entry) {
    const row = storeEntryToDb(entry, null, null, userId)
    const { created_at, created_by, ...updateFields } = row
    const { error } = await supabase.from('entries').update({ ...updateFields, updated_at: new Date().toISOString() }).eq('id', entryId)
    if (error) throw new Error(error.message)
    return
  }
  const parentEntry = entries.find((e) => e.subtasks.some((s) => s.id === entryId))
  if (parentEntry) {
    const row = storeEntryToDb(parentEntry, null, null, userId)
    const { created_at, created_by, ...updateFields } = row
    const { error } = await supabase.from('entries').update({ ...updateFields, updated_at: new Date().toISOString() }).eq('id', parentEntry.id)
    if (error) throw new Error(error.message)
  }
}

async function dbSyncRisk(projectId: string, risk: Risk, userId: string): Promise<void> {
  const row = storeRiskToDb(risk, projectId, userId)
  const { created_at, created_by, ...updateFields } = row
  const { error } = await supabase
    .from('risks')
    .update({ ...updateFields, updated_at: new Date().toISOString() })
    .eq('id', risk.id)
  if (error) throw new Error(error.message)
}

/** Grava um template no banco (compartilhado pelo time). Sem a tabela (migração não aplicada), fica só local. */
function saveTemplateRow(kind: 'project' | 'incident', data: ProjectTemplate | IncidentTemplate): void {
  sync(async () => {
    const { error } = await supabase.from('app_templates').upsert({ id: data.id, kind, data, updated_by: getUserId(), updated_at: new Date().toISOString() })
    if (error && !/app_templates/.test(error.message)) throw new Error(error.message)
  })
}

async function syncGlobalSettings(settings: AppSettings, userId: string): Promise<void> {
  const value = {
    holidays: settings.holidays,
    holidayNames: settings.holidayNames,
    defaultLanguage: settings.defaultLanguage,
    dateFormat: settings.dateFormat,
    workdays: settings.workdays,
    allowMultipleClientGroups: settings.allowMultipleClientGroups ?? false,
  }
  const { error } = await supabase
    .from('settings')
    .upsert({ key: 'config', value, updated_at: new Date().toISOString(), updated_by: userId }, { onConflict: 'key' })
  if (error) throw new Error(error.message)
}

// ─── store ───────────────────────────────────────────────────────────────────

export const useAppStore = create<AppStore>()(
  persist(
    (set, get) => ({
      projects: [],
      projectsLoading: false,
      projectSaving: false,
      archivedProjects: [],
      archivedProjectsLoaded: false,
      teamDirectory: [],
      invitedUsers: [],
      notifications: [],
      clients: [],
      clientsLoading: false,
      archivedClients: [],
      archivedClientsLoaded: false,
      contacts: [],
      contactsLoading: false,
      clientGroups: [],
      incidents: [],
      incidentsLoading: false,
      squads: [],
      squadMembers: [],
      projectCycles: [],
      projectContacts: [],
      incidentTimeLogs: [],
      standaloneTasks: [],
      standaloneTasksLoaded: false,
      cancelledTasks: [],
      cancelledTasksLoaded: false,
      closeOutQueue: [],
      settings: {
        holidays: [],
        holidayNames: {},
        templates: DEFAULT_TEMPLATES,
        incidentTemplates: [],
        defaultLanguage: 'pt',
        dateFormat: 'DD/MM/YYYY',
        workdays: 'mon-fri',
      },

      // ── Load / Settings ───────────────────────────────────────────────────

      async loadProjects() {
        set({ projectsLoading: true })
        try {
          const { data: projectRows, error: projError } = await supabase
            .from('projects')
            .select('*')
            .eq('archived', false)
            .order('created_at')

          if (projError) throw new Error(projError.message)
          if (!projectRows?.length) {
            set({ projects: [], projectsLoading: false })
            return
          }

          const ids = projectRows.map((p) => p.id)

          const [phasesRes, entriesRes, commentsRes, risksRes, reportLinksRes, projectClientsRes, delayRes, openPointsRes, meetingLogsRes, historyRes, diaryCommentsRes, reportModelsRes] = await Promise.all([
            supabase.from('phases').select('*').in('project_id', ids),
            supabase.from('entries').select('*').in('project_id', ids),
            supabase.from('comments').select('*').in('project_id', ids),
            supabase.from('risks').select('*').in('project_id', ids),
            supabase.from('status_report_links').select('*').in('project_id', ids),
            supabase.from('project_clients').select('*').in('project_id', ids),
            supabase.from('delay_log').select('*').in('project_id', ids),
            supabase.from('open_points').select('*').in('project_id', ids).order('created_at', { ascending: false }),
            supabase.from('meeting_logs').select('*').in('project_id', ids).order('date', { ascending: false }),
            supabase.from('history').select('*').in('project_id', ids).order('date', { ascending: false }),
            supabase.from('diary_comments').select('*').in('project_id', ids),
            supabase.from('report_models').select('*').in('project_id', ids),
          ])

          const phases = phasesRes.data ?? []
          const entries = entriesRes.data ?? []
          const comments = commentsRes.data ?? []
          const risks = risksRes.data ?? []
          const report_links = reportLinksRes.data ?? []
          const project_clients = projectClientsRes.data ?? []
          const delay_log = delayRes.data ?? []
          const open_points = openPointsRes.data ?? []
          const meeting_logs = meetingLogsRes.data ?? []
          const history = historyRes.data ?? []
          const diary_comments = diaryCommentsRes.data ?? []

          const projects = projectRows.map((project) =>
            dbProjectToStore({
              project,
              phases: phases.filter((ph) => ph.project_id === project.id),
              entries: entries.filter((e) => e.project_id === project.id),
              comments: comments.filter((c) => c.project_id === project.id),
              delay_log: delay_log.filter((d) => d.project_id === project.id),
              risks: risks.filter((r) => r.project_id === project.id),
              report_links: report_links.filter((r) => r.project_id === project.id),
              report_models: (reportModelsRes.data ?? []).filter((m) => m.project_id === project.id),
              project_clients: project_clients.filter((pc) => pc.project_id === project.id),
              open_points: open_points.filter((op) => op.project_id === project.id),
              meeting_logs: meeting_logs.filter((m) => m.project_id === project.id),
              history: history.filter((h) => h.project_id === project.id),
              diary_comments: diary_comments.filter((c) => c.project_id === project.id),
            } as DbProjectFull)
          )

          set({ projects, projectsLoading: false })
        } catch (err) {
          useToastStore.getState().addToast(
            err instanceof Error ? err.message : 'Erro ao carregar projetos'
          )
          set({ projectsLoading: false })
        }
      },

      async loadSettings() {
        try {
          const { data } = await supabase
            .from('settings')
            .select('value')
            .eq('key', 'config')
            .single()
          if (!data?.value) return
          const v = data.value as Partial<AppSettings>
          set((s) => ({
            settings: {
              ...s.settings,
              ...(v.holidays !== undefined && { holidays: v.holidays }),
              ...(v.holidayNames !== undefined && { holidayNames: v.holidayNames }),
              ...(v.defaultLanguage !== undefined && { defaultLanguage: v.defaultLanguage }),
              ...(v.dateFormat !== undefined && { dateFormat: v.dateFormat }),
              ...(v.workdays !== undefined && { workdays: v.workdays }),
              ...(v.allowMultipleClientGroups !== undefined && { allowMultipleClientGroups: v.allowMultipleClientGroups }),
            },
          }))
        } catch {
          // silently fail — settings will use defaults
        }
      },

      async loadTeamDirectory() {
        try {
          const { data } = await supabase.from('profiles').select('*').order('name')
          set({ teamDirectory: data ?? [] })
        } catch {
          // silently fail — directory picker just won't offer any registered users
        }
      },

      async loadInvitedUsers() {
        try {
          const { data } = await supabase.from('invited_users').select('*').order('invited_at', { ascending: false })
          set({ invitedUsers: data ?? [] })
        } catch {
          // silently fail — non-admins get a permission error from RLS, that's expected
        }
      },

      async inviteUser(data) {
        const userId = getUserId()
        const { data: row, error } = await supabase
          .from('invited_users')
          .insert({ email: data.email.trim().toLowerCase(), name: data.name?.trim() || null, role: data.role, invited_by: userId })
          .select()
          .single()
        if (error) {
          useToastStore.getState().addToast(error.message)
          return
        }
        set((s) => ({ invitedUsers: [row as DbInvitedUser, ...s.invitedUsers] }))
      },

      async deleteInvite(id) {
        const prev = get().invitedUsers
        set((s) => ({ invitedUsers: s.invitedUsers.filter((i) => i.id !== id) }))
        const { error } = await supabase.from('invited_users').delete().eq('id', id)
        if (error) {
          set({ invitedUsers: prev })
          useToastStore.getState().addToast(error.message)
        }
      },

      async updateProfileRole(id, role) {
        const prev = get().teamDirectory
        set((s) => ({ teamDirectory: s.teamDirectory.map((p) => p.id === id ? { ...p, role } : p) }))
        const { error } = await supabase.from('profiles').update({ role }).eq('id', id)
        if (error) {
          set({ teamDirectory: prev })
          useToastStore.getState().addToast(error.message)
        }
      },

      async updateProfileLeader(id, leaderId) {
        const before = get().teamDirectory.find((p) => p.id === id)?.leader_id ?? null
        const setLeader = (value: string | null) =>
          set((s) => ({ teamDirectory: s.teamDirectory.map((p) => p.id === id ? { ...p, leader_id: value } : p) }))
        setLeader(leaderId)
        const { error } = await supabase.from('profiles').update({ leader_id: leaderId }).eq('id', id)
        if (error) {
          setLeader(before)
          useToastStore.getState().addToast(error.message)
        }
      },

      async updateProfileJobTitle(id, jobTitle) {
        const before = get().teamDirectory.find((p) => p.id === id)?.job_title ?? null
        const value = jobTitle.trim() || null
        if (value === before) return
        const setTitle = (v: string | null) =>
          set((s) => ({ teamDirectory: s.teamDirectory.map((p) => p.id === id ? { ...p, job_title: v } : p) }))
        setTitle(value)
        const { error } = await supabase.from('profiles').update({ job_title: value }).eq('id', id)
        if (error) {
          setTitle(before)
          useToastStore.getState().addToast(error.message)
        }
      },

      async setProfileActive(id, active) {
        const prev = get().teamDirectory
        set((s) => ({ teamDirectory: s.teamDirectory.map((p) => p.id === id ? { ...p, active } : p) }))
        const { error } = await supabase.from('profiles').update({ active }).eq('id', id)
        if (error) {
          set({ teamDirectory: prev })
          useToastStore.getState().addToast(error.message)
        }
      },

      async loadNotifications() {
        try {
          const userId = getUserId()
          const { data, error } = await supabase
            .from('notifications')
            .select('*')
            .eq('user_id', userId)
            .order('created_at', { ascending: false })
            .limit(30)
          if (error) throw new Error(error.message)
          set({ notifications: data ?? [] })
        } catch {
          // silently fail — not signed in yet, or table not migrated
        }
      },

      subscribeNotifications() {
        const userId = useAuthStore.getState().user?.id
        if (!userId || notificationsChannel?.userId === userId) return
        if (notificationsChannel) supabase.removeChannel(notificationsChannel.channel)
        const channel = supabase
          .channel(`notifications:${userId}`)
          .on(
            'postgres_changes',
            { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
            (payload) => {
              const n = payload.new as DbNotification
              set((s) => ({ notifications: [n, ...s.notifications.filter((x) => x.id !== n.id)] }))
            },
          )
          .subscribe()
        notificationsChannel = { userId, channel }
      },

      unsubscribeNotifications() {
        if (notificationsChannel) supabase.removeChannel(notificationsChannel.channel)
        notificationsChannel = null
      },

      async markNotificationRead(id) {
        const prev = get().notifications
        set((s) => ({ notifications: s.notifications.map((n) => n.id === id ? { ...n, read: true } : n) }))
        const { error } = await supabase.from('notifications').update({ read: true }).eq('id', id)
        if (error) set({ notifications: prev })
      },

      async markAllNotificationsRead() {
        const prev = get().notifications
        const unreadIds = prev.filter((n) => !n.read).map((n) => n.id)
        if (unreadIds.length === 0) return
        set((s) => ({ notifications: s.notifications.map((n) => ({ ...n, read: true })) }))
        const { error } = await supabase.from('notifications').update({ read: true }).in('id', unreadIds)
        if (error) set({ notifications: prev })
      },

      async loadClients() {
        set({ clientsLoading: true })
        try {
          const { data: clientRows, error } = await supabase.from('clients').select('*').eq('archived', false).order('name')
          if (error) throw new Error(error.message)
          if (!clientRows?.length) {
            set({ clients: [], clientsLoading: false })
            return
          }
          const ids = clientRows.map((c) => c.id)
          const { data: csHistoryRows, error: csError } = await supabase.from('client_cs_history').select('*').in('client_id', ids)
          if (csError) throw new Error(csError.message)
          const clients = clientRows.map((row) => dbClientToStore(row, csHistoryRows ?? []))
          set({ clients, clientsLoading: false })
        } catch (err) {
          useToastStore.getState().addToast(err instanceof Error ? err.message : 'Erro ao carregar clientes')
          set({ clientsLoading: false })
        }
      },

      async loadContacts() {
        set({ contactsLoading: true })
        try {
          const [contactsRes, linksRes] = await Promise.all([
            supabase.from('contacts').select('*').order('name'),
            supabase.from('contact_clients').select('*'),
          ])
          if (contactsRes.error) throw new Error(contactsRes.error.message)
          if (linksRes.error) throw new Error(linksRes.error.message)
          const links = linksRes.data ?? []
          const contacts = (contactsRes.data ?? []).map((row) => dbClientContactToStore(row, links))
          set({ contacts, contactsLoading: false })
        } catch (err) {
          useToastStore.getState().addToast(err instanceof Error ? err.message : 'Erro ao carregar contatos')
          set({ contactsLoading: false })
        }
      },

      async loadClientGroups() {
        try {
          const [groupsRes, membersRes, contactsRes] = await Promise.all([
            supabase.from('client_groups').select('*').order('name'),
            supabase.from('client_group_members').select('group_id, client_id'),
            supabase.from('client_group_contacts').select('group_id, contact_id'),
          ])
          if (groupsRes.error) throw new Error(groupsRes.error.message)
          if (membersRes.error) throw new Error(membersRes.error.message)
          if (contactsRes.error) throw new Error(contactsRes.error.message)
          const clientGroups: ClientGroup[] = (groupsRes.data ?? []).map((g) => ({
            id: g.id,
            name: g.name,
            createdAt: g.created_at ?? undefined,
            clientIds: (membersRes.data ?? []).filter((m) => m.group_id === g.id).map((m) => m.client_id),
            contactIds: (contactsRes.data ?? []).filter((c) => c.group_id === g.id).map((c) => c.contact_id),
          }))
          set({ clientGroups })
        } catch (err) {
          const msg = err instanceof Error ? err.message : ''
          if (/does not exist|schema cache/i.test(msg)) return   // migration de grupos ainda não aplicada: o app segue sem grupos
          useToastStore.getState().addToast(msg || 'Erro ao carregar grupos de clientes')
        }
      },

      async loadArchivedClients() {
        set({ archivedClientsLoaded: false })
        try {
          const { data, error } = await supabase.from('clients').select('*').eq('archived', true).order('name')
          if (error) throw new Error(error.message)
          const archivedClients = (data ?? []).map((row) => dbClientToStore(row, []))
          set({ archivedClients, archivedClientsLoaded: true })
        } catch (err) {
          useToastStore.getState().addToast(err instanceof Error ? err.message : 'Erro ao carregar clientes arquivados')
          set({ archivedClientsLoaded: true })
        }
      },

      async archiveClient(id) {
        const prev = get().clients
        const client = prev.find((c) => c.id === id)
        set((s) => ({
          clients: s.clients.filter((c) => c.id !== id),
          archivedClients: client ? [...s.archivedClients, { ...client, archived: true }] : s.archivedClients,
        }))
        const { error } = await supabase.from('clients').update({ archived: true }).eq('id', id)
        if (error) {
          set((s) => ({ clients: prev, archivedClients: s.archivedClients.filter((c) => c.id !== id) }))
          useToastStore.getState().addToast(error.message)
        }
      },

      async unarchiveClient(id) {
        const client = get().archivedClients.find((c) => c.id === id)
        if (!client) return
        const prevArchived = get().archivedClients
        set((s) => ({
          archivedClients: s.archivedClients.filter((c) => c.id !== id),
          clients: [...s.clients, { ...client, archived: false }],
        }))
        const { error } = await supabase.from('clients').update({ archived: false }).eq('id', id)
        if (error) {
          set((s) => ({ archivedClients: prevArchived, clients: s.clients.filter((c) => c.id !== id) }))
          useToastStore.getState().addToast(error.message)
        }
      },

      async loadIncidents() {
        set({ incidentsLoading: true })
        try {
          const { data: incidentRows, error } = await supabase.from('incidents').select('*').order('created_at', { ascending: false })
          if (error) throw new Error(error.message)
          if (!incidentRows?.length) {
            set({ incidents: [], incidentsLoading: false })
            return
          }
          const ids = incidentRows.map((i) => i.id)
          const [clientLinksRes, projectLinksRes, stakeholdersRes, entriesRes, openPointsRes, historyRes, diaryCommentsRes] = await Promise.all([
            supabase.from('incident_clients').select('*').in('incident_id', ids),
            supabase.from('incident_projects').select('*').in('incident_id', ids),
            supabase.from('incident_stakeholders').select('*').in('incident_id', ids),
            supabase.from('entries').select('*').in('incident_id', ids),
            supabase.from('open_points').select('*').in('incident_id', ids),
            supabase.from('history').select('*').in('incident_id', ids),
            supabase.from('diary_comments').select('*').in('incident_id', ids),
          ])
          const clientLinks = clientLinksRes.data ?? []
          const projectLinks = projectLinksRes.data ?? []
          const stakeholders = stakeholdersRes.data ?? []
          const entries = entriesRes.data ?? []
          const entryIds = entries.map((e) => e.id)
          const commentsRes = entryIds.length > 0
            ? await supabase.from('comments').select('*').in('entry_id', entryIds)
            : { data: [] }
          const comments = commentsRes.data ?? []
          const openPoints = openPointsRes.data ?? []
          const history = historyRes.data ?? []
          const diaryComments = diaryCommentsRes.data ?? []
          const incidents = incidentRows.map((incident) =>
            dbIncidentToStore({ incident, clientLinks, projectLinks, stakeholders, entries, comments, openPoints, history, diaryComments } as DbIncidentFull)
          )
          set({ incidents, incidentsLoading: false })
        } catch (err) {
          useToastStore.getState().addToast(err instanceof Error ? err.message : 'Erro ao carregar incidentes')
          set({ incidentsLoading: false })
        }
      },

      async loadStandaloneTasks() {
        try {
          const { data: entryRows, error } = await supabase
            .from('entries')
            .select('*')
            .is('project_id', null)
            .is('incident_id', null)
            .order('created_at', { ascending: false })
          if (error) throw new Error(error.message)
          if (!entryRows?.length) {
            set({ standaloneTasks: [], standaloneTasksLoaded: true })
            return
          }
          const entryIds = entryRows.map((e) => e.id)
          const { data: commentRows } = await supabase.from('comments').select('*').in('entry_id', entryIds)
          const comments = commentRows ?? []
          // As canceladas ficam na lista própria (loadCancelledTasks), fora das tarefas soltas.
          const standaloneTasks = entryRows.filter((row) => !row.cancelled_at).map((row) => dbEntryToStorePartial(row, comments))
          set({ standaloneTasks, standaloneTasksLoaded: true })
        } catch (err) {
          useToastStore.getState().addToast(err instanceof Error ? err.message : 'Erro ao carregar tarefas soltas')
          set({ standaloneTasksLoaded: true })
        }
      },

      async archiveProject(id) {
        const prev = get().projects
        const project = prev.find((p) => p.id === id)
        set((s) => ({
          projects: s.projects.filter((p) => p.id !== id),
          archivedProjects: project
            ? [...s.archivedProjects, { ...project, archived: true }]
            : s.archivedProjects,
        }))
        const { error } = await supabase
          .from('projects')
          .update({ archived: true, updated_at: new Date().toISOString() })
          .eq('id', id)
        if (error) {
          set((s) => ({
            projects: prev,
            archivedProjects: s.archivedProjects.filter((p) => p.id !== id),
          }))
          useToastStore.getState().addToast(error.message)
        }
      },

      async loadArchivedProjects() {
        set({ archivedProjectsLoaded: false })
        try {
          const { data: projectRows, error } = await supabase
            .from('projects')
            .select('*')
            .eq('archived', true)
            .eq('hidden', false)
            .order('updated_at', { ascending: false })
          if (error) throw new Error(error.message)
          if (!projectRows?.length) {
            set({ archivedProjects: [], archivedProjectsLoaded: true })
            return
          }
          const ids = projectRows.map((p) => p.id)
          const [phasesRes, entriesRes, commentsRes, risksRes, reportLinksRes, projectClientsRes, delayRes, openPointsRes, meetingLogsRes, historyRes, diaryCommentsRes, reportModelsRes] = await Promise.all([
            supabase.from('phases').select('*').in('project_id', ids),
            supabase.from('entries').select('*').in('project_id', ids),
            supabase.from('comments').select('*').in('project_id', ids),
            supabase.from('risks').select('*').in('project_id', ids),
            supabase.from('status_report_links').select('*').in('project_id', ids),
            supabase.from('project_clients').select('*').in('project_id', ids),
            supabase.from('delay_log').select('*').in('project_id', ids),
            supabase.from('open_points').select('*').in('project_id', ids).order('created_at', { ascending: false }),
            supabase.from('meeting_logs').select('*').in('project_id', ids).order('date', { ascending: false }),
            supabase.from('history').select('*').in('project_id', ids).order('date', { ascending: false }),
            supabase.from('diary_comments').select('*').in('project_id', ids),
            supabase.from('report_models').select('*').in('project_id', ids),
          ])
          const archivedProjects = projectRows.map((project) =>
            dbProjectToStore({
              project,
              phases: (phasesRes.data ?? []).filter((ph) => ph.project_id === project.id),
              entries: (entriesRes.data ?? []).filter((e) => e.project_id === project.id),
              comments: (commentsRes.data ?? []).filter((c) => c.project_id === project.id),
              delay_log: (delayRes.data ?? []).filter((d) => d.project_id === project.id),
              risks: (risksRes.data ?? []).filter((r) => r.project_id === project.id),
              report_links: (reportLinksRes.data ?? []).filter((r) => r.project_id === project.id),
              report_models: (reportModelsRes.data ?? []).filter((m) => m.project_id === project.id),
              project_clients: (projectClientsRes.data ?? []).filter((pc) => pc.project_id === project.id),
              open_points: (openPointsRes.data ?? []).filter((op) => op.project_id === project.id),
              meeting_logs: (meetingLogsRes.data ?? []).filter((m) => m.project_id === project.id),
              history: (historyRes.data ?? []).filter((h) => h.project_id === project.id),
              diary_comments: (diaryCommentsRes.data ?? []).filter((c) => c.project_id === project.id),
            } as DbProjectFull)
          )
          set({ archivedProjects, archivedProjectsLoaded: true })
        } catch (err) {
          useToastStore.getState().addToast(err instanceof Error ? err.message : 'Erro ao carregar projetos arquivados')
          set({ archivedProjectsLoaded: true })
        }
      },

      async unarchiveProject(id) {
        const project = get().archivedProjects.find((p) => p.id === id)
        if (!project) return
        const palette = ['#F59E0B','#10B981','#3B82F6','#8B5CF6','#EC4899','#EF4444','#06B6D4','#84CC16']
        const color = palette[get().projects.length % palette.length]
        const prevArchived = get().archivedProjects
        set((s) => ({
          archivedProjects: s.archivedProjects.filter((p) => p.id !== id),
          projects: [...s.projects, { ...project, archived: false, color }],
        }))
        const { error } = await supabase
          .from('projects')
          .update({ archived: false, updated_at: new Date().toISOString() })
          .eq('id', id)
        if (error) {
          set((s) => ({
            archivedProjects: prevArchived,
            projects: s.projects.filter((p) => p.id !== id),
          }))
          useToastStore.getState().addToast(error.message)
        }
      },

      async hideProject(id) {
        const prevArchived = get().archivedProjects
        set((s) => ({ archivedProjects: s.archivedProjects.filter((p) => p.id !== id) }))
        const { error } = await supabase
          .from('projects')
          .update({ hidden: true, updated_at: new Date().toISOString() })
          .eq('id', id)
        if (error) {
          set({ archivedProjects: prevArchived })
          useToastStore.getState().addToast(error.message)
        }
      },

      // ── Projects ──────────────────────────────────────────────────────────

      createProject({ blank, ...data }) {
        const id = uuid()
        const { settings } = get()
        const template = blank ? undefined : settings.templates.find((t) => t.type === data.type)
        const today = new Date().toISOString().split('T')[0]

        let phases: Phase[] = []

        if (template) {
          const idMap = new Map<string, string>()

          phases = template.phases.map((tp) => {
            const entries: Entry[] = tp.entries.map((te) => {
              const newId = uuid()
              idMap.set(te.id, newId)
              return {
                id: newId,
                type: te.type,
                name: te.nameKey ? i18n.t(te.nameKey, { lng: data.language }) : te.name,
                // Templates antigos (salvos nas configurações) não trazem o marcador: o nome Documentação também vale.
                isDocumentation: te.type === 'task' && (te.isDocumentation || isDocumentationName(te.nameKey ? i18n.t(te.nameKey, { lng: data.language }) : te.name)) ? true : undefined,
                responsible: te.responsible,
                dependsOn: [],
                isCritical: false,
                plannedStart: te.type === 'task' ? today : undefined,
                plannedEnd: te.type === 'task' ? today : undefined,
                plannedDate: te.type !== 'task' ? today : undefined,
                durationDays: te.durationDays,
                durationHours: te.durationHours,
                riskFlag: 'none',
                status: 'pending',
                subtasks: [],
                comments: [],
                links: [],
                order: te.order,
              }
            })
            return { id: uuid(), name: tp.nameKey ? i18n.t(tp.nameKey, { lng: data.language }) : tp.name, order: tp.order, entries }
          })

          const allTemplateEntries = template.phases.flatMap((p) => p.entries)
          for (const phase of phases) {
            for (const entry of phase.entries) {
              const templateEntryId = [...idMap.entries()].find(([, newId]) => newId === entry.id)?.[0]
              const te = allTemplateEntries.find((e) => e.id === templateEntryId)
              if (te) {
                entry.dependsOn = te.dependsOn.map((oldId) => idMap.get(oldId) ?? oldId).filter(Boolean)
              }
            }
          }

          phases = applyIsCritical(phases)
        }

        const palette = ['#F59E0B','#10B981','#3B82F6','#8B5CF6','#EC4899','#EF4444','#06B6D4','#84CC16']
        const color = palette[get().projects.length % palette.length]

        const clientIds = data.clientIds ?? []
        const primaryClient = clientIds[0] ? get().clients.find((c) => c.id === clientIds[0]) : undefined

        const project: Project = {
          ...data,
          id,
          color,
          phases,
          clientIds,
          clientId: clientIds[0],
          client: primaryClient?.name ?? '',
          risks: [],
          reportLinks: [],
          delayLog: [],
          team: [],
          links: [],
          status: 'planning',
        }

        const prevProjects = get().projects
        const historyEntry: HistoryEntry = {
          id: uuid(), event: 'project_created', title: data.name, comments: [], createdAt: new Date().toISOString(),
        }
        set((s) => ({
          projects: [...s.projects, { ...project, history: [historyEntry] }],
          projectSaving: true,
        }))

        ;(async () => {
          try {
            const userId = getUserId()
            const flat = storeProjectToDb(project, userId)
            const { error: pe } = await supabase.from('projects').insert(flat.project)
            if (pe) throw new Error(pe.message)
            if (flat.phases.length) {
              const { error: phe } = await supabase.from('phases').insert(flat.phases)
              if (phe) throw new Error(phe.message)
            }
            if (flat.entries.length) {
              const { error: ee } = await supabase.from('entries').insert(flat.entries)
              if (ee) throw new Error(ee.message)
            }
            if (project.clientIds.length) {
              const { error: pce } = await supabase.from('project_clients').insert(
                project.clientIds.map((clientId) => ({ project_id: id, client_id: clientId })),
              )
              if (pce) throw new Error(pce.message)
            }
          } catch (err) {
            set({ projects: prevProjects })
            useToastStore.getState().addToast(
              err instanceof Error ? err.message : 'Erro ao criar projeto'
            )
            return
          } finally {
            set({ projectSaving: false })
          }

          // Only insert the "project_created" history row once the project row itself
          // is confirmed in the DB — doing this earlier/concurrently could violate
          // history_project_id_fkey if the project insert above failed or was still in flight.
          insertHistoryRow({ type: 'project', id }, historyEntry).catch((err) => {
            useToastStore.getState().addToast(err instanceof Error ? err.message : 'Erro ao salvar histórico')
          })
        })()

        return id
      },

      updateProject(id, patch) {
        const prev = get().projects
        // As anotações do projeto são um documento colaborativo: só um texto realmente novo (vindo de fora do editor)
        // descarta o documento vivo. Um patch que repete o valor atual não deve derrubar quem está editando.
        const overviewChanged = patch.overview !== undefined && patch.overview !== prev.find((p) => p.id === id)?.overview
        const wasDone = prev.find((p) => p.id === id)?.status === 'done'
        set((s) => ({
          projects: mutateProject(s.projects, id, (p) => ({ ...p, ...patch })),
        }))
        // Entrou em Concluído e ainda há tarefas abertas: pergunta se também devem ser concluídas.
        if (patch.status === 'done' && !wasDone) {
          const updated = get().projects.find((p) => p.id === id)
          if (updated && openTasksOfProject(updated).length > 0) get().enqueueCloseOut({ kind: 'project', id })
        }
        sync(async () => {
          const project = get().projects.find((p) => p.id === id)
          if (!project) return
          if (overviewChanged) await resetCollabDoc('project.overview', id)
          await dbSyncProjectRow(project, getUserId())
        }, () => set({ projects: prev }))
      },

      async setProjectCharterDoc(id, markdown) {
        // Atualização direcionada: nunca usa dbSyncProjectRow, que regrava a linha inteira a partir da memória
        // deste navegador e poderia sobrescrever um documento mais novo de outra pessoa.
        set((s) => ({ projects: mutateProject(s.projects, id, (p) => ({ ...p, charterDoc: markdown })) }))
        const { error } = await supabase.from('projects').update({ charter_doc: markdown }).eq('id', id)
        if (error) useToastStore.getState().addToast(error.message)
      },

      async replaceProjectCharterDoc(id, markdown) {
        await get().setProjectCharterDoc(id, markdown)
        const { error } = await supabase.rpc('collab_reset', { p_doc: `project_${id}_charter` })
        if (error) useToastStore.getState().addToast(error.message)
      },

      async setDocField(kind, ref, markdown) {
        // Memória primeiro (a tela já mostra o texto), depois a projeção no banco. Nunca passa pelas gravações de
        // linha inteira: elas poderiam sobrescrever um documento mais novo de outra pessoa.
        switch (kind) {
          case 'incident.description':
            set((s) => ({ incidents: mutateIncident(s.incidents, ref.id, (i) => ({ ...i, description: markdown })) }))
            break
          case 'client.notes':
            set((s) => ({ clients: mutateClient(s.clients, ref.id, (c) => ({ ...c, notes: markdown })) }))
            break
          case 'project.overview':
            set((s) => ({ projects: mutateProject(s.projects, ref.id, (p) => ({ ...p, overview: markdown })) }))
            break
          case 'meeting.notes':
            if (ref.projectId) {
              set((s) => ({ projects: mutateProject(s.projects, ref.projectId!, (p) => ({ ...p, meetings: (p.meetings ?? []).map((m) => (m.id === ref.id ? { ...m, notes: markdown } : m)) })) }))
            }
            break
          case 'openpoint.description':
            if (ref.scope?.type === 'project') {
              set((s) => ({ projects: mutateProject(s.projects, ref.scope!.id, (p) => ({ ...p, openPoints: (p.openPoints ?? []).map((op) => (op.id === ref.id ? { ...op, description: markdown } : op)) })) }))
            } else if (ref.scope) {
              set((s) => ({ incidents: mutateIncident(s.incidents, ref.scope!.id, (i) => ({ ...i, openPoints: i.openPoints.map((op) => (op.id === ref.id ? { ...op, description: markdown } : op)) })) }))
            }
            break
          case 'history.detail':
            if (ref.scope?.type === 'project') {
              set((s) => ({ projects: mutateProject(s.projects, ref.scope!.id, (p) => ({ ...p, history: (p.history ?? []).map((h) => (h.id === ref.id ? { ...h, detail: markdown } : h)) })) }))
            } else if (ref.scope) {
              set((s) => ({ incidents: mutateIncident(s.incidents, ref.scope!.id, (i) => ({ ...i, history: i.history.map((h) => (h.id === ref.id ? { ...h, detail: markdown } : h)) })) }))
            }
            break
        }
        const { table, column } = DOC_FIELDS[kind]
        const { error } = await supabase.rpc('collab_set_projection', { p_table: table, p_id: ref.id, p_column: column, p_md: markdown })
        if (error) useToastStore.getState().addToast(error.message)
      },

      renameProject(id, name) {
        const prev = get().projects
        const oldName = prev.find((p) => p.id === id)?.name
        const trimmed = name.trim()
        if (!trimmed || trimmed === oldName) return
        set((s) => ({
          projects: mutateProject(s.projects, id, (p) => ({ ...p, name: trimmed })),
        }))
        get().addHistoryEntry({ type: 'project', id }, { event: 'name_changed', title: trimmed, detail: oldName })

        sync(async () => {
          const project = get().projects.find((p) => p.id === id)
          if (!project) return
          await dbSyncProjectRow(project, getUserId())
        }, () => set({ projects: prev }))
      },

      linkProjectClient(projectId, clientId) {
        const allClients = get().clients
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => {
            if (p.clientIds.includes(clientId)) return p
            const clientIds = [...p.clientIds, clientId]
            const primary = allClients.find((c) => c.id === clientIds[0])
            return { ...p, clientIds, clientId: clientIds[0], client: primary?.name ?? '' }
          }),
        }))
        sync(async () => {
          const { error } = await supabase.from('project_clients').insert({ project_id: projectId, client_id: clientId })
          if (error) throw new Error(error.message)
          const project = get().projects.find((p) => p.id === projectId)
          if (project) await dbSyncProjectRow(project, getUserId())
        })
      },

      unlinkProjectClient(projectId, clientId) {
        const allClients = get().clients
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => {
            const clientIds = p.clientIds.filter((id) => id !== clientId)
            const primary = allClients.find((c) => c.id === clientIds[0])
            return { ...p, clientIds, clientId: clientIds[0], client: primary?.name ?? '' }
          }),
        }))
        sync(async () => {
          const { error } = await supabase.from('project_clients').delete().eq('project_id', projectId).eq('client_id', clientId)
          if (error) throw new Error(error.message)
          const project = get().projects.find((p) => p.id === projectId)
          if (project) await dbSyncProjectRow(project, getUserId())
        })
      },

      deleteProject(id) {
        const prev = get().projects
        set((s) => ({ projects: s.projects.filter((p) => p.id !== id) }))
        sync(async () => {
          const { error } = await supabase.from('projects').delete().eq('id', id)
          if (error) throw new Error(error.message)
        }, () => set({ projects: prev }))
      },

      importProject(project) {
        const prevProjects = get().projects
        set((s) => ({ projects: [...s.projects, project], projectSaving: true }))
        ;(async () => {
          try {
            const userId = getUserId()
            const flat = storeProjectToDb(project, userId)
            await supabase.from('projects').upsert(flat.project)
            if (flat.phases.length) await supabase.from('phases').upsert(flat.phases)
            if (flat.entries.length) await supabase.from('entries').upsert(flat.entries)
            if (flat.risks.length) await supabase.from('risks').upsert(flat.risks)
            if (flat.delay_log.length) await supabase.from('delay_log').upsert(flat.delay_log)
            if (flat.comments.length) await supabase.from('comments').upsert(flat.comments)
          } catch (err) {
            set({ projects: prevProjects })
            useToastStore.getState().addToast(
              err instanceof Error ? err.message : 'Erro ao importar projeto'
            )
          } finally {
            set({ projectSaving: false })
          }
        })()
      },

      duplicateProject(source, overrides) {
        const newId = uuid()

        // Pre-map all top-level entry IDs so dependsOn can be remapped
        const entryIdMap = new Map<string, string>()
        for (const phase of source.phases) {
          for (const entry of phase.entries) {
            entryIdMap.set(entry.id, uuid())
          }
        }

        const resetEntry = (entry: Entry): Entry => ({
          ...entry,
          id: entryIdMap.get(entry.id) ?? uuid(),
          dependsOn: entry.dependsOn.map((oldId) => entryIdMap.get(oldId) ?? oldId),
          actualStart: undefined,
          actualEnd: undefined,
          status: 'pending' as EntryStatus,
          statusOverride: false,
          riskFlag: 'none' as RiskFlag,
          comments: [],
          baselineStart: undefined,
          baselineEnd: undefined,
          baselineDate: undefined,
          subtasks: entry.subtasks.map((sub) => ({
            ...sub,
            id: uuid(),
            actualStart: undefined,
            actualEnd: undefined,
            status: 'pending' as EntryStatus,
            statusOverride: false,
            riskFlag: 'none' as RiskFlag,
            comments: [],
            baselineStart: undefined,
            baselineEnd: undefined,
            baselineDate: undefined,
          })),
        })

        const phases = applyIsCritical(
          source.phases.map((ph) => ({
            id: uuid(),
            name: ph.name,
            order: ph.order,
            entries: ph.entries.map(resetEntry),
          }))
        )

        const palette = ['#F59E0B','#10B981','#3B82F6','#8B5CF6','#EC4899','#EF4444','#06B6D4','#84CC16']
        const color = palette[get().projects.length % palette.length]

        const primaryClient = overrides.clientIds[0] ? get().clients.find((c) => c.id === overrides.clientIds[0]) : undefined

        const newProject: Project = {
          ...overrides,
          clientId: overrides.clientIds[0],
          client: primaryClient?.name ?? '',
          id: newId,
          color,
          type: source.type,
          phases,
          risks: source.risks.map((r) => ({
            ...r,
            id: uuid(),
            actionTasks: r.actionTasks
              .filter((t) => !t.done)
              .map((t) => ({ ...t, id: uuid() })),
          })),
          delayLog: [],
          reportLinks: [],
          team: source.team.map((m) => ({ ...m, id: uuid() })),
          links: source.links.map((l) => ({ ...l, id: uuid() })),
          charter: source.charter ? { ...source.charter } : undefined,
          charterDoc: source.charterDoc,
          overview: source.overview,
          status: 'planning',
          archived: false,
          baselineSetAt: undefined,
        }

        const prevProjects = get().projects
        set((s) => ({ projects: [...s.projects, newProject], projectSaving: true }))

        ;(async () => {
          try {
            const userId = getUserId()
            const flat = storeProjectToDb(newProject, userId)
            const { error: pe } = await supabase.from('projects').insert(flat.project)
            if (pe) throw new Error(pe.message)
            if (newProject.charterDoc) {
              // charter_doc não vai no insert geral (ver setProjectCharterDoc): copia à parte.
              const { error: cde } = await supabase.from('projects').update({ charter_doc: newProject.charterDoc }).eq('id', newId)
              if (cde) throw new Error(cde.message)
            }
            if (flat.phases.length) {
              const { error: phe } = await supabase.from('phases').insert(flat.phases)
              if (phe) throw new Error(phe.message)
            }
            if (flat.entries.length) {
              const { error: ee } = await supabase.from('entries').insert(flat.entries)
              if (ee) throw new Error(ee.message)
            }
            if (flat.risks.length) {
              const { error: re } = await supabase.from('risks').insert(flat.risks)
              if (re) throw new Error(re.message)
            }
            if (newProject.clientIds.length) {
              const { error: pce } = await supabase.from('project_clients').insert(
                newProject.clientIds.map((clientId) => ({ project_id: newId, client_id: clientId })),
              )
              if (pce) throw new Error(pce.message)
            }
          } catch (err) {
            set({ projects: prevProjects })
            useToastStore.getState().addToast(
              err instanceof Error ? err.message : 'Erro ao duplicar projeto'
            )
          } finally {
            set({ projectSaving: false })
          }
        })()

        return newId
      },

      // ── Phases ────────────────────────────────────────────────────────────

      addPhase(projectId, name) {
        const phaseId = uuid()
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            phases: [
              ...p.phases,
              { id: phaseId, name, order: p.phases.length, entries: [] },
            ],
          })),
        }))
        const project = get().projects.find((p) => p.id === projectId)
        if (project) {
          for (const clientId of project.clientIds) {
            notifyClientCsAndOwners(get().clients, clientId, `Nova fase "${name}" criada em "${project.name}"`, `/projects/${projectId}?tab=plan`)
          }
        }
        sync(async () => {
          const { error } = await supabase.from('phases').insert({
            id: phaseId,
            project_id: projectId,
            name,
            order: get().projects.find((p) => p.id === projectId)?.phases.length ?? 0,
            created_at: new Date().toISOString(),
          })
          if (error) throw new Error(error.message)
        }, () => set({ projects: prev }))
      },

      updatePhase(projectId, phaseId, patch) {
        const prev = get().projects
        const prevPhase = prev.find((p) => p.id === projectId)?.phases.find((ph) => ph.id === phaseId)
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            phases: p.phases.map((ph) => (ph.id === phaseId ? { ...ph, ...patch } : ph)),
          })),
        }))
        if (patch.name && patch.name !== prevPhase?.name) {
          const project = get().projects.find((p) => p.id === projectId)
          if (project) {
            for (const clientId of project.clientIds) {
              notifyClientCsAndOwners(get().clients, clientId, `Fase "${prevPhase?.name ?? ''}" renomeada para "${patch.name}" em "${project.name}"`, `/projects/${projectId}?tab=plan`)
            }
          }
        }
        sync(async () => {
          const phase = get().projects.find((p) => p.id === projectId)?.phases.find((ph) => ph.id === phaseId)
          if (!phase) return
          const { error } = await supabase
            .from('phases')
            .update({ name: phase.name, order: phase.order })
            .eq('id', phaseId)
          if (error) throw new Error(error.message)
        }, () => set({ projects: prev }))
      },

      updatePhaseStatus(projectId, phaseId, patch) {
        const prev = get().projects
        const now = new Date().toISOString()
        const userId = getUserId()
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            phases: p.phases.map((ph) => (ph.id === phaseId
              ? { ...ph, statusInfo: { ...ph.statusInfo, ...patch, updatedAt: now, updatedBy: userId } }
              : ph)),
          })),
        }))
        sync(async () => {
          const phase = get().projects.find((p) => p.id === projectId)?.phases.find((ph) => ph.id === phaseId)
          if (!phase) return
          const { error } = await supabase.from('phases').update(phaseStatusToDb(phase.statusInfo)).eq('id', phaseId)
          if (error) throw new Error(error.message)
        }, () => set({ projects: prev }))
      },

      deletePhase(projectId, phaseId) {
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            phases: p.phases.filter((ph) => ph.id !== phaseId),
          })),
        }))
        sync(async () => {
          await supabase.from('entries').delete().eq('phase_id', phaseId)
          const { error } = await supabase.from('phases').delete().eq('id', phaseId)
          if (error) throw new Error(error.message)
        }, () => set({ projects: prev }))
      },

      reorderPhases(projectId, phases) {
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({ ...p, phases })),
        }))
        sync(async () => {
          await Promise.all(
            phases.map((ph) =>
              supabase.from('phases').update({ order: ph.order }).eq('id', ph.id)
            )
          )
        }, () => set({ projects: prev }))
      },

      // ── Entries ───────────────────────────────────────────────────────────

      addEntry(projectId, phaseId, entryData) {
        const entryId = uuid()
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) =>
            refreshCriticalPath({
              ...p,
              phases: p.phases.map((ph) =>
                ph.id !== phaseId
                  ? ph
                  : {
                      ...ph,
                      entries: [
                        ...ph.entries,
                        {
                          ...entryData,
                          id: entryId,
                          isCritical: false,
                          subtasks: [],
                          comments: [],
                          links: [],
                        },
                      ],
                    },
              ),
            }),
          ),
        }))
        sync(async () => {
          const userId = getUserId()
          const project = get().projects.find((p) => p.id === projectId)
          const phase = project?.phases.find((ph) => ph.id === phaseId)
          const entry = phase?.entries.find((e) => e.id === entryId)
          if (!entry || !phase || !project) return
          const { error } = await supabase.from('entries').insert(storeEntryToDb(entry, phaseId, projectId, userId))
          if (error) throw new Error(error.message)
        }, () => set({ projects: prev }))
      },

      addUnassignedEntry(projectId, entryData) {
        const existingBucket = get().projects.find((p) => p.id === projectId)?.phases.find((ph) => ph.isUnassigned)
        const phaseId = existingBucket?.id ?? uuid()
        const bucketIsNew = !existingBucket
        const entryId = uuid()
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => {
            const phases = bucketIsNew
              ? [...p.phases, { id: phaseId, name: 'Sem fase', order: p.phases.length, entries: [], isUnassigned: true }]
              : p.phases
            return refreshCriticalPath({
              ...p,
              phases: phases.map((ph) =>
                ph.id !== phaseId
                  ? ph
                  : { ...ph, entries: [...ph.entries, { ...entryData, id: entryId, isCritical: false, subtasks: [], comments: [], links: [] }] },
              ),
            })
          }),
        }))
        sync(async () => {
          // The bucket phase must exist in the DB before the entry insert below
          // (entries.phase_id FK) — awaiting this first avoids the race that
          // once broke createProject (Fase 8.11 fix).
          if (bucketIsNew) {
            const order = get().projects.find((p) => p.id === projectId)?.phases.findIndex((ph) => ph.id === phaseId) ?? 0
            const { error: phaseError } = await supabase.from('phases').insert({
              id: phaseId, project_id: projectId, name: 'Sem fase', order,
              created_at: new Date().toISOString(), is_unassigned: true,
            })
            if (phaseError) throw new Error(phaseError.message)
          }
          const userId = getUserId()
          const project = get().projects.find((p) => p.id === projectId)
          const phase = project?.phases.find((ph) => ph.id === phaseId)
          const entry = phase?.entries.find((e) => e.id === entryId)
          if (!entry || !phase || !project) return
          const { error } = await supabase.from('entries').insert(storeEntryToDb(entry, phaseId, projectId, userId))
          if (error) throw new Error(error.message)
        }, () => set({ projects: prev }))
      },

      moveEntryToUnassignedPhase(projectId, fromPhaseId, entryId) {
        const existingBucket = get().projects.find((p) => p.id === projectId)?.phases.find((ph) => ph.isUnassigned)
        const toPhaseId = existingBucket?.id ?? uuid()
        const bucketIsNew = !existingBucket
        if (fromPhaseId === toPhaseId) return
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => {
            const basePhases = bucketIsNew
              ? [...p.phases, { id: toPhaseId, name: 'Sem fase', order: p.phases.length, entries: [], isUnassigned: true }]
              : p.phases
            let movedEntry: Entry | undefined
            const phases = basePhases.map((ph) => {
              if (ph.id !== fromPhaseId) return ph
              const found = ph.entries.find((e) => e.id === entryId)
              if (found) movedEntry = found
              return { ...ph, entries: ph.entries.filter((e) => e.id !== entryId) }
            })
            if (!movedEntry) return p
            const entry = movedEntry
            return refreshCriticalPath({
              ...p,
              phases: phases.map((ph) =>
                ph.id !== toPhaseId ? ph : { ...ph, entries: [...ph.entries, entry] }
              ),
            })
          }),
        }))
        sync(async () => {
          if (bucketIsNew) {
            const order = get().projects.find((p) => p.id === projectId)?.phases.findIndex((ph) => ph.id === toPhaseId) ?? 0
            const { error: phaseError } = await supabase.from('phases').insert({
              id: toPhaseId, project_id: projectId, name: 'Sem fase', order,
              created_at: new Date().toISOString(), is_unassigned: true,
            })
            if (phaseError) throw new Error(phaseError.message)
          }
          const project = get().projects.find((p) => p.id === projectId)
          if (!project) return
          await dbSyncAllEntries(project, getUserId())
        }, () => set({ projects: prev }))
      },

      addSubtask(projectId, phaseId, parentId, entryData) {
        const subtaskId = uuid()
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) =>
            refreshCriticalPath({
              ...p,
              phases: p.phases.map((ph) =>
                ph.id !== phaseId
                  ? ph
                  : {
                      ...ph,
                      entries: ph.entries.map((e) =>
                        e.id !== parentId
                          ? e
                          : {
                              ...e,
                              subtasks: [
                                ...e.subtasks,
                                {
                                  ...entryData,
                                  id: subtaskId,
                                  isCritical: false,
                                  subtasks: [],
                                  comments: [],
                                  links: [],
                                },
                              ],
                            },
                      ),
                    },
              ),
            }),
          ),
        }))
        sync(async () => {
          const userId = getUserId()
          const project = get().projects.find((p) => p.id === projectId)
          const phase = project?.phases.find((ph) => ph.id === phaseId)
          const parentEntry = phase?.entries.find((e) => e.id === parentId)
          if (!parentEntry || !phase || !project) return
          const row = storeEntryToDb(parentEntry, phaseId, projectId, userId)
          const { created_at, created_by, ...updateFields } = row
          const { error } = await supabase
            .from('entries')
            .update({ ...updateFields, updated_at: new Date().toISOString() })
            .eq('id', parentId)
          if (error) throw new Error(error.message)
        }, () => set({ projects: prev }))
      },

      updateEntry(projectId, entryId, patch) {
        const prev = get().projects
        const prevEntry = findEntryDeep(prev.find((p) => p.id === projectId)?.phases ?? [], entryId)
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) =>
            refreshCriticalPath({
              ...p,
              phases: p.phases.map((ph) => ({
                ...ph,
                entries: ph.entries.map((e) => {
                  if (e.id === entryId) return { ...e, ...patch, ...applyStatusTransitionDates(e, patch), lastActivityAt: new Date().toISOString() }
                  const hasSub = e.subtasks.some((sub) => sub.id === entryId)
                  if (!hasSub) return e
                  return { ...e, subtasks: e.subtasks.map((sub) => (sub.id === entryId ? { ...sub, ...patch, ...applyStatusTransitionDates(sub, patch) } : sub)) }
                }),
              })),
            }),
          ),
        }))
        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          if (!project) return
          await dbSyncEntry(project, entryId, getUserId())
        }, () => set({ projects: prev }))
        if (patch.owners) {
          const entryName = patch.name ?? prevEntry?.name ?? 'uma tarefa'
          notifyNewOwners(prevEntry?.owners, patch.owners, `Você foi adicionado como responsável em "${entryName}"`, taskLink({ projectId }, entryId))
        }
        if (patch.status) {
          const entryName = patch.name ?? prevEntry?.name ?? 'uma tarefa'
          notifyValidatorOnValidationEntry(prevEntry?.status, patch.status, patch.owners ?? prevEntry?.owners, entryName, taskLink({ projectId }, entryId))
        }
      },

      deleteEntry(projectId, phaseId, entryId) {
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) =>
            refreshCriticalPath({
              ...p,
              phases: p.phases.map((ph) =>
                ph.id !== phaseId
                  ? {
                      ...ph,
                      // Unlink child meetings whose parent is the deleted entry
                      entries: ph.entries.map((e) =>
                        e.parentEntryId === entryId ? { ...e, parentEntryId: undefined } : e,
                      ),
                    }
                  : {
                      ...ph,
                      entries: ph.entries
                        .filter((e) => e.id !== entryId)
                        .map((e) => ({
                          ...e,
                          subtasks: e.subtasks.filter((sub) => sub.id !== entryId),
                        })),
                    },
              ),
            }),
          ),
        }))
        sync(async () => {
          const { error: delErr } = await supabase.from('entries').delete().eq('id', entryId)
          if (!delErr) {
            const project = get().projects.find((p) => p.id === projectId)
            if (project) {
              const userId = getUserId()
              await dbSyncAllEntries(project, userId)
            }
          }
        }, () => set({ projects: prev }))
      },

      moveEntryToPhase(projectId, fromPhaseId, toPhaseId, entryId) {
        if (fromPhaseId === toPhaseId) return
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => {
            let movedEntry: Entry | undefined
            const phases = p.phases.map((ph) => {
              if (ph.id !== fromPhaseId) return ph
              const found = ph.entries.find((e) => e.id === entryId)
              if (found) movedEntry = found
              return { ...ph, entries: ph.entries.filter((e) => e.id !== entryId) }
            })
            if (!movedEntry) return p
            const entry = movedEntry
            return refreshCriticalPath({
              ...p,
              phases: phases.map((ph) =>
                ph.id !== toPhaseId ? ph : { ...ph, entries: [...ph.entries, entry] }
              ),
            })
          }),
        }))
        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          if (!project) return
          await dbSyncAllEntries(project, getUserId())
        }, () => set({ projects: prev }))
      },

      /** Drag-and-drop reorder: moves entryId to sit right before beforeEntryId
       *  (append to the end if beforeEntryId is null/not found). Works within
       *  the same phase (pure reorder) or across phases (move + position) —
       *  `order` is renumbered by final array position on the target phase. */
      reorderEntry(projectId, fromPhaseId, toPhaseId, entryId, beforeEntryId) {
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => {
            let movedEntry: Entry | undefined
            const phases = p.phases.map((ph) => {
              if (ph.id !== fromPhaseId) return ph
              const found = ph.entries.find((e) => e.id === entryId)
              if (found) movedEntry = found
              return { ...ph, entries: ph.entries.filter((e) => e.id !== entryId) }
            })
            if (!movedEntry) return p
            const entry = movedEntry
            return refreshCriticalPath({
              ...p,
              phases: phases.map((ph) => {
                if (ph.id !== toPhaseId) return ph
                const entries = [...ph.entries]
                const idx = beforeEntryId ? entries.findIndex((e) => e.id === beforeEntryId) : -1
                if (idx === -1) entries.push(entry)
                else entries.splice(idx, 0, entry)
                return { ...ph, entries: entries.map((e, i) => ({ ...e, order: i })) }
              }),
            })
          }),
        }))
        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          if (!project) return
          await dbSyncAllEntries(project, getUserId())
        }, () => set({ projects: prev }))
      },

      convertToSubtask(projectId, phaseId, entryId, parentEntryId) {
        if (entryId === parentEntryId) return
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => {
            let moved: Entry | undefined
            const phases = p.phases.map((ph) => {
              if (ph.id !== phaseId) return ph
              const found = ph.entries.find((e) => e.id === entryId)
              if (found) moved = found
              return { ...ph, entries: ph.entries.filter((e) => e.id !== entryId) }
            })
            if (!moved) return p
            const entry = moved
            return refreshCriticalPath({
              ...p,
              phases: phases.map((ph) =>
                ph.id !== phaseId
                  ? ph
                  : {
                      ...ph,
                      entries: ph.entries.map((e) =>
                        e.id !== parentEntryId ? e : { ...e, subtasks: [...e.subtasks, entry] },
                      ),
                    },
              ),
            })
          }),
        }))
        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          if (!project) return
          await dbSyncAllEntries(project, getUserId())
        }, () => set({ projects: prev }))
      },

      promoteSubtaskToEntry(projectId, phaseId, parentEntryId, subtaskId) {
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => {
            let promoted: Entry | undefined
            const phases = p.phases.map((ph) => {
              if (ph.id !== phaseId) return ph
              return {
                ...ph,
                entries: ph.entries.map((e) => {
                  if (e.id !== parentEntryId) return e
                  const found = e.subtasks.find((sub) => sub.id === subtaskId)
                  if (found) promoted = found
                  return { ...e, subtasks: e.subtasks.filter((sub) => sub.id !== subtaskId) }
                }),
              }
            })
            if (!promoted) return p
            const entry = promoted
            return refreshCriticalPath({
              ...p,
              phases: phases.map((ph) => (ph.id !== phaseId ? ph : { ...ph, entries: [...ph.entries, entry] })),
            })
          }),
        }))
        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          if (!project) return
          await dbSyncAllEntries(project, getUserId())
        }, () => set({ projects: prev }))
      },

      updateEntryStatus(projectId, entryId, status) {
        const nowTs = new Date().toISOString()
        const prev = get().projects
        const prevEntry = findEntryDeep(prev.find((p) => p.id === projectId)?.phases ?? [], entryId)
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            phases: p.phases.map((ph) => ({
              ...ph,
              entries: ph.entries.map((e) => {
                const update = (entry: Entry): Entry => {
                  const patch: Partial<Entry> = { status, statusOverride: true, lastActivityAt: nowTs }
                  return { ...entry, ...patch, ...applyStatusTransitionDates(entry, patch) }
                }
                if (e.id === entryId) return update(e)
                return { ...e, subtasks: e.subtasks.map((sub) => (sub.id === entryId ? update(sub) : sub)) }
              }),
            })),
          })),
        }))
        // auto-history: status changed
        const entry = findEntryDeep(get().projects.find((p) => p.id === projectId)?.phases ?? [], entryId)
        if (entry) get().addHistoryEntry({ type: 'project', id: projectId }, { event: 'status_changed', title: entry.name, detail: status, linkedId: entryId, linkedType: 'entry' })
        if (entry) notifyValidatorOnValidationEntry(prevEntry?.status, status, entry.owners, entry.name, taskLink({ projectId }, entryId))

        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          if (!project) return
          await dbSyncEntry(project, entryId, getUserId())
        }, () => set({ projects: prev }))
      },

      resetStatusOverride(projectId, entryId) {
        const today = new Date().toISOString().split('T')[0]
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            phases: p.phases.map((ph) => ({
              ...ph,
              entries: ph.entries.map((e) => {
                const reset = (entry: Entry): Entry => {
                  const updated = { ...entry, statusOverride: false }
                  return applyAutoStatus(updated, today)
                }
                if (e.id === entryId) return reset(e)
                return { ...e, subtasks: e.subtasks.map((sub) => (sub.id === entryId ? reset(sub) : sub)) }
              }),
            })),
          })),
        }))
        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          if (!project) return
          await dbSyncEntry(project, entryId, getUserId())
        }, () => set({ projects: prev }))
      },

      recalculateStatuses(projectId) {
        const today = new Date().toISOString().split('T')[0]
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            phases: p.phases.map((ph) => ({
              ...ph,
              entries: ph.entries.map((e) => ({
                ...applyAutoStatus(e, today),
                subtasks: e.subtasks.map((sub) => applyAutoStatus(sub, today)),
              })),
            })),
          })),
        }))
        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          if (!project) return
          await dbSyncAllEntries(project, getUserId())
        }, () => set({ projects: prev }))
      },

      updateEntryRisk(projectId, entryId, flag) {
        get().updateEntry(projectId, entryId, { riskFlag: flag })
      },

      // ── Date changes ──────────────────────────────────────────────────────

      changeEntryDate(projectId, entryId, field, value, justification) {
        const project = get().projects.find((p) => p.id === projectId)
        if (!project) return

        const { settings } = get()
        const prevEntry = findEntryDeep(project.phases, entryId)
        const prev = get().projects

        const newPhases = applyIsCritical(
          applyDateChange(project, entryId, field, value, settings.holidays),
        )

        const updatedEntry = findEntryDeep(newPhases, entryId)

        let daysDiff = 0
        if (prevEntry && updatedEntry && (field === 'plannedStart' || field === 'plannedEnd' || field === 'plannedDate')) {
          // Mudar o início empurra o fim junto: o atraso é medido sempre pelo fim.
          const prevDate = field === 'plannedDate' ? prevEntry.plannedDate : prevEntry.plannedEnd
          const newDate = field === 'plannedDate' ? updatedEntry.plannedDate : updatedEntry.plannedEnd
          if (prevDate && newDate) {
            daysDiff = workdaysBetween(parseISO(prevDate), parseISO(newDate), parseHolidays(settings.holidays), settings.workdays)
          }
        }

        const delayLog = [...project.delayLog]
        let newDelayId: string | undefined

        if (justification && prevEntry && daysDiff !== 0 && Math.abs(daysDiff) > 0) {
          newDelayId = uuid()
          delayLog.push({
            id: newDelayId,
            date: new Date().toISOString().split('T')[0],
            entryId,
            entryName: prevEntry.name,
            days: daysDiff,
            responsibility: justification.responsibility,
            type: justification.type,
            description: justification.description,
            comments: '',
            triggeredBy: 'manual',
          })
        }

        const today = new Date().toISOString().split('T')[0]
        // Only the entry the user directly edited counts as "activity" here —
        // a dependent shifted by the cascade wasn't itself worked on, so its
        // lastActivityAt is left untouched.
        const nowTs = new Date().toISOString()
        const phasesWithAutoStatus = newPhases.map((ph) => ({
          ...ph,
          entries: ph.entries.map((e) => {
            const withStatus = { ...applyAutoStatus(e, today), subtasks: e.subtasks.map((sub) => applyAutoStatus(sub, today)) }
            if (withStatus.id === entryId) return { ...withStatus, lastActivityAt: nowTs }
            if (withStatus.subtasks.some((sub) => sub.id === entryId)) {
              return { ...withStatus, subtasks: withStatus.subtasks.map((sub) => (sub.id === entryId ? { ...sub, lastActivityAt: nowTs } : sub)) }
            }
            return withStatus
          }),
        }))

        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            phases: phasesWithAutoStatus,
            delayLog,
          })),
        }))

        sync(async () => {
          const userId = getUserId()
          const updated = get().projects.find((p) => p.id === projectId)
          if (!updated) return
          await dbSyncAllEntries(updated, userId)
          if (newDelayId) {
            const delayEntry = updated.delayLog.find((d) => d.id === newDelayId)
            if (delayEntry) {
              const { error } = await supabase.from('delay_log').insert(storeDelayLogToDb(delayEntry, projectId, userId))
              if (error) throw new Error(error.message)
            }
          }
        }, () => set({ projects: prev }))
      },

      // ── Baseline ──────────────────────────────────────────────────────────

      setBaseline(projectId) {
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            baselineSetAt: new Date().toISOString(),
            phases: p.phases.map((ph) => ({
              ...ph,
              entries: ph.entries.map((e) => ({
                ...e,
                ...computeBaselineFields(e),
                subtasks: e.subtasks.map((sub) => ({
                  ...sub,
                  ...computeBaselineFields(sub),
                })),
              })),
            })),
          })),
        }))
        get().addHistoryEntry({ type: 'project', id: projectId }, { event: 'baseline_set', title: 'Baseline' })

        sync(async () => {
          const userId = getUserId()
          const project = get().projects.find((p) => p.id === projectId)
          if (!project) return
          await dbSyncProjectRow(project, userId)
          await dbSyncAllEntries(project, userId)
        }, () => set({ projects: prev }))
      },

      clearBaseline(projectId) {
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            baselineSetAt: undefined,
            phases: p.phases.map((ph) => ({
              ...ph,
              entries: ph.entries.map((e) => ({
                ...e,
                baselineStart: undefined,
                baselineEnd: undefined,
                baselineDate: undefined,
                subtasks: e.subtasks.map((sub) => ({
                  ...sub,
                  baselineStart: undefined,
                  baselineEnd: undefined,
                  baselineDate: undefined,
                })),
              })),
            })),
          })),
        }))
        sync(async () => {
          const userId = getUserId()
          const project = get().projects.find((p) => p.id === projectId)
          if (!project) return
          await dbSyncProjectRow(project, userId)
          await dbSyncAllEntries(project, userId)
        }, () => set({ projects: prev }))
      },

      // ── Risks ─────────────────────────────────────────────────────────────

      addRisk(projectId, risk) {
        const id = uuid()
        const newRisk: Risk = { ...risk, id }
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            risks: [...p.risks, newRisk],
          })),
        }))
        get().addHistoryEntry({ type: 'project', id: projectId }, { event: 'risk_added', title: risk.description, linkedId: id, linkedType: 'risk' })

        sync(async () => {
          const userId = getUserId()
          const { error } = await supabase.from('risks').insert(storeRiskToDb(newRisk, projectId, userId))
          if (error) throw new Error(error.message)
        }, () => set({ projects: prev }))
      },

      updateRisk(projectId, riskId, patch) {
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            risks: p.risks.map((r) => (r.id === riskId ? { ...r, ...patch } : r)),
          })),
        }))
        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          const risk = project?.risks.find((r) => r.id === riskId)
          if (!risk) return
          await dbSyncRisk(projectId, risk, getUserId())
        }, () => set({ projects: prev }))
      },

      deleteRisk(projectId, riskId) {
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            risks: p.risks.filter((r) => r.id !== riskId),
          })),
        }))
        sync(async () => {
          const { error } = await supabase.from('risks').delete().eq('id', riskId)
          if (error) throw new Error(error.message)
        }, () => set({ projects: prev }))
      },

      // ── Status report links ──────────────────────────────────────────────

      async generateReportLink(projectId, html, label, overwriteId, comment) {
        const project = get().projects.find((p) => p.id === projectId)
        if (!project) throw new Error('Projeto não encontrado')

        const existing = overwriteId ? project.reportLinks.find((l) => l.id === overwriteId) : undefined
        if (overwriteId && !existing) throw new Error('Link não encontrado')
        if (!existing && project.reportLinks.length >= MAX_REPORT_LINKS) {
          throw new Error(`Limite de ${MAX_REPORT_LINKS} links por projeto — apague um antes de gerar outro.`)
        }

        const userId = getUserId()
        const storagePath = existing ? existing.storagePath : `${projectId}/${uuid()}.html`

        const { error: uploadError } = await supabase.storage
          .from('status-reports')
          .upload(storagePath, new Blob([html], { type: 'text/html' }), { upsert: true, contentType: 'text/html' })
        if (uploadError) throw new Error(uploadError.message)

        const generatedAt = new Date().toISOString()

        if (existing) {
          const { error } = await supabase
            .from('status_report_links')
            .update({ label, generated_at: generatedAt, created_by: userId, comment: comment?.trim() || null })
            .eq('id', existing.id)
          if (error) throw new Error(error.message)
          set((s) => ({
            projects: mutateProject(s.projects, projectId, (p) => ({
              ...p,
              reportLinks: p.reportLinks.map((l) => (l.id === existing.id ? { ...l, label, generatedAt, comment: comment?.trim() || undefined } : l)),
            })),
          }))
        } else {
          const id = uuid()
          const { error } = await supabase.from('status_report_links').insert({
            id, project_id: projectId, storage_path: storagePath, label, generated_at: generatedAt, created_by: userId, comment: comment?.trim() || null,
          })
          if (error) throw new Error(error.message)
          const newLink: ReportLink = dbReportLinkToStore({
            id, project_id: projectId, storage_path: storagePath, label, generated_at: generatedAt, created_by: userId, comment: comment?.trim() || null,
          })
          set((s) => ({
            projects: mutateProject(s.projects, projectId, (p) => ({
              ...p,
              reportLinks: [...p.reportLinks, newLink],
            })),
          }))
        }
      },

      async saveReportModel(projectId, name, config, overwriteId) {
        const cleanName = name.trim().slice(0, 80)
        if (!cleanName) throw new Error('Dê um nome ao modelo.')
        const project = get().projects.find((p) => p.id === projectId)
        if (!project) throw new Error('Projeto não encontrado')
        const models = project.reportModels ?? []
        const fold = (v: string) => v.trim().toLowerCase()
        if (models.some((m) => m.id !== overwriteId && fold(m.name) === fold(cleanName))) throw new Error('Já existe um modelo com esse nome neste projeto.')
        const now = new Date().toISOString()
        const existing = overwriteId ? models.find((m) => m.id === overwriteId) : undefined
        if (overwriteId && !existing) throw new Error('Modelo não encontrado')
        let model: ReportModel
        if (existing) {
          const { error } = await supabase.from('report_models').update({ name: cleanName, config, updated_at: now }).eq('id', existing.id)
          if (error) throw new Error(error.message)
          model = { ...existing, name: cleanName, config, updatedAt: now }
        } else {
          const id = uuid()
          const row = { id, project_id: projectId, name: cleanName, config, created_by: getUserId(), created_at: now, updated_at: now }
          const { error } = await supabase.from('report_models').insert(row)
          if (error) throw new Error(error.message)
          model = dbReportModelToStore(row)
        }
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            reportModels: existing
              ? (p.reportModels ?? []).map((m) => (m.id === model.id ? model : m))
              : [...(p.reportModels ?? []), model],
          })),
        }))
        return model
      },

      async deleteReportModel(projectId, modelId) {
        const { error } = await supabase.from('report_models').delete().eq('id', modelId)
        if (error) throw new Error(error.message)
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            reportModels: (p.reportModels ?? []).filter((m) => m.id !== modelId),
          })),
        }))
      },

      deleteReportLink(projectId, linkId) {
        const prev = get().projects
        const link = prev.find((p) => p.id === projectId)?.reportLinks.find((l) => l.id === linkId)
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            reportLinks: p.reportLinks.filter((l) => l.id !== linkId),
          })),
        }))
        sync(async () => {
          if (link) await supabase.storage.from('status-reports').remove([link.storagePath])
          const { error } = await supabase.from('status_report_links').delete().eq('id', linkId)
          if (error) throw new Error(error.message)
        }, () => set({ projects: prev }))
      },

      addActionTask(projectId, riskId, task) {
        const id = uuid()
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            risks: p.risks.map((r) => r.id === riskId ? { ...r, actionTasks: [...r.actionTasks, { ...task, id }] } : r),
          })),
        }))
        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          const risk = project?.risks.find((r) => r.id === riskId)
          if (!risk) return
          await dbSyncRisk(projectId, risk, getUserId())
        }, () => set({ projects: prev }))
      },

      updateActionTask(projectId, riskId, taskId, patch) {
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            risks: p.risks.map((r) => r.id === riskId ? { ...r, actionTasks: r.actionTasks.map((t) => t.id === taskId ? { ...t, ...patch } : t) } : r),
          })),
        }))
        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          const risk = project?.risks.find((r) => r.id === riskId)
          if (!risk) return
          await dbSyncRisk(projectId, risk, getUserId())
        }, () => set({ projects: prev }))
      },

      toggleActionTask(projectId, riskId, taskId) {
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            risks: p.risks.map((r) => r.id === riskId ? { ...r, actionTasks: r.actionTasks.map((t) => t.id === taskId ? { ...t, done: !t.done } : t) } : r),
          })),
        }))
        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          const risk = project?.risks.find((r) => r.id === riskId)
          if (!risk) return
          await dbSyncRisk(projectId, risk, getUserId())
        }, () => set({ projects: prev }))
      },

      deleteActionTask(projectId, riskId, taskId) {
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            risks: p.risks.map((r) => r.id === riskId ? { ...r, actionTasks: r.actionTasks.filter((t) => t.id !== taskId) } : r),
          })),
        }))
        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          const risk = project?.risks.find((r) => r.id === riskId)
          if (!risk) return
          await dbSyncRisk(projectId, risk, getUserId())
        }, () => set({ projects: prev }))
      },

      addDelayLogEntry(projectId, entry) {
        const id = uuid()
        const newEntry: DelayLogEntry = { ...entry, id }
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            delayLog: [...p.delayLog, newEntry],
          })),
        }))
        get().addHistoryEntry({ type: 'project', id: projectId }, { event: 'delay_logged', title: entry.entryName, detail: `${entry.days > 0 ? '+' : ''}${entry.days}d — ${entry.description}`, linkedType: 'entry' })

        sync(async () => {
          const userId = getUserId()
          const { error } = await supabase.from('delay_log').insert(storeDelayLogToDb(newEntry, projectId, userId))
          if (error) throw new Error(error.message)
        }, () => set({ projects: prev }))
      },

      updateDelayLogEntry(projectId, entryId, patch) {
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            delayLog: p.delayLog.map((e) => e.id === entryId ? { ...e, ...patch } : e),
          })),
        }))
        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          const entry = project?.delayLog.find((d) => d.id === entryId)
          if (!entry) return
          const userId = getUserId()
          const row = storeDelayLogToDb(entry, projectId, userId)
          const { error } = await supabase
            .from('delay_log')
            .update({
              entry_id: row.entry_id,
              entry_name: row.entry_name,
              days: row.days,
              description: row.description,
              responsibility: row.responsibility,
              type: row.type,
              triggered_by: row.triggered_by,
            })
            .eq('id', entryId)
          if (error) throw new Error(error.message)
        }, () => set({ projects: prev }))
      },

      deleteDelayLogEntry(projectId, entryId) {
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            delayLog: p.delayLog.filter((e) => e.id !== entryId),
          })),
        }))
        sync(async () => {
          const { error } = await supabase.from('delay_log').delete().eq('id', entryId)
          if (error) throw new Error(error.message)
        }, () => set({ projects: prev }))
      },

      setColumnVisibility(projectId, visibility) {
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            columnVisibility: visibility,
          })),
        }))
        // columnVisibility is not in DbProject — skip DB sync
      },

      // ── Team ──────────────────────────────────────────────────────────────

      addTeamMember(projectId, member) {
        const id = uuid()
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            team: [...p.team, { ...member, id }],
          })),
        }))
        get().addHistoryEntry({ type: 'project', id: projectId }, { event: 'member_added', title: member.name, detail: member.role })

        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          if (!project) return
          await dbSyncProjectRow(project, getUserId())
        }, () => set({ projects: prev }))
      },

      updateTeamMember(projectId, memberId, patch) {
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            team: p.team.map((m) => (m.id === memberId ? { ...m, ...patch } : m)),
          })),
        }))
        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          if (!project) return
          await dbSyncProjectRow(project, getUserId())
        }, () => set({ projects: prev }))
      },

      removeTeamMember(projectId, memberId) {
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            team: p.team.filter((m) => m.id !== memberId),
          })),
        }))
        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          if (!project) return
          await dbSyncProjectRow(project, getUserId())
        }, () => set({ projects: prev }))
      },

      // ── Project links ─────────────────────────────────────────────────────

      addProjectLink(projectId, link) {
        const id = uuid()
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            links: [...p.links, { ...link, id }],
          })),
        }))
        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          if (!project) return
          await dbSyncProjectRow(project, getUserId())
        }, () => set({ projects: prev }))
      },

      removeProjectLink(projectId, linkId) {
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            links: p.links.filter((l) => l.id !== linkId),
          })),
        }))
        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          if (!project) return
          await dbSyncProjectRow(project, getUserId())
        }, () => set({ projects: prev }))
      },

      // ── Entry links ───────────────────────────────────────────────────────

      addEntryLink(projectId, entryId, link) {
        const linkId = uuid()
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            phases: p.phases.map((ph) => ({
              ...ph,
              entries: ph.entries.map((e) => {
                if (e.id === entryId) return { ...e, links: [...e.links, { ...link, id: linkId }] }
                const hasSub = e.subtasks.some((sub) => sub.id === entryId)
                if (!hasSub) return e
                return { ...e, subtasks: e.subtasks.map((sub) => sub.id === entryId ? { ...sub, links: [...sub.links, { ...link, id: linkId }] } : sub) }
              }),
            })),
          })),
        }))
        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          if (!project) return
          await dbSyncEntry(project, entryId, getUserId())
        }, () => set({ projects: prev }))
      },

      removeEntryLink(projectId, entryId, linkId) {
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            phases: p.phases.map((ph) => ({
              ...ph,
              entries: ph.entries.map((e) => {
                if (e.id === entryId) return { ...e, links: e.links.filter((l) => l.id !== linkId) }
                const hasSub = e.subtasks.some((sub) => sub.id === entryId)
                if (!hasSub) return e
                return { ...e, subtasks: e.subtasks.map((sub) => sub.id === entryId ? { ...sub, links: sub.links.filter((l) => l.id !== linkId) } : sub) }
              }),
            })),
          })),
        }))
        sync(async () => {
          const project = get().projects.find((p) => p.id === projectId)
          if (!project) return
          await dbSyncEntry(project, entryId, getUserId())
        }, () => set({ projects: prev }))
      },

      // ── Comments ──────────────────────────────────────────────────────────

      addComment(projectId, entryId, comment) {
        // Compatibilidade (painel de comentários do Plano, comentário em massa): vira um comentário comum, sem resposta.
        get().addEntryComment({ type: 'project', projectId }, entryId, { text: comment.text })
      },

      removeComment(_projectId, entryId, commentId) {
        get().deleteEntryComment(entryId, commentId)
      },

      addEntryComment(scope, entryId, { text, parentId }) {
        const body = text.trim()
        if (!body) return
        const id = uuid()
        const nowTs = new Date().toISOString()
        const profile = useAuthStore.getState().profile
        const userId = useAuthStore.getState().user?.id
        const newComment: EntryComment = {
          id, author: profile?.name ?? profile?.email ?? 'Usuário', text: body, createdAt: nowTs,
          authorId: userId, authorAvatar: profile?.avatar_url ?? undefined, parentId,
        }
        const prev = { projects: get().projects, incidents: get().incidents, standaloneTasks: get().standaloneTasks }
        set((s) => mapEntryEverywhere(s, entryId, (e) => ({ ...e, comments: [...e.comments, newComment], lastActivityAt: nowTs })))
        sync(async () => {
          const { error } = await supabase.from('comments').insert({
            id,
            project_id: scope.type === 'project' ? scope.projectId : null,
            entry_id: entryId,
            author_id: userId ?? null,
            author_name: newComment.author,
            author_avatar: newComment.authorAvatar ?? null,
            text: body,
            parent_id: parentId ?? null,
            created_at: nowTs,
          })
          if (error) throw new Error(error.message)
          // Comentários moram numa tabela própria: a atividade nova (last_activity_at) precisa de uma gravação à parte.
          if (scope.type === 'project') {
            const project = get().projects.find((p) => p.id === scope.projectId)
            if (project) await dbSyncEntry(project, entryId, getUserId())
          } else if (scope.type === 'incident') {
            const incident = get().incidents.find((i) => i.id === scope.incidentId)
            if (incident) await dbSyncIncidentEntry(incident, entryId, getUserId())
          } else {
            await dbSyncStandaloneEntry(get().standaloneTasks, entryId, getUserId())
          }
        }, () => set(prev))
      },

      editEntryComment(entryId, commentId, text) {
        const body = text.trim()
        if (!body) return
        const nowTs = new Date().toISOString()
        const prev = { projects: get().projects, incidents: get().incidents, standaloneTasks: get().standaloneTasks }
        set((s) => mapEntryEverywhere(s, entryId, (e) => ({ ...e, comments: e.comments.map((c) => (c.id === commentId ? { ...c, text: body, updatedAt: nowTs } : c)) })))
        sync(async () => {
          const { error } = await supabase.from('comments').update({ text: body }).eq('id', commentId)
          if (error) throw new Error(error.message)
        }, () => set(prev))
      },

      deleteEntryComment(entryId, commentId) {
        const prev = { projects: get().projects, incidents: get().incidents, standaloneTasks: get().standaloneTasks }
        set((s) => mapEntryEverywhere(s, entryId, (e) => ({ ...e, comments: withoutThread(e.comments, commentId) })))
        sync(async () => {
          // As respostas saem junto (on delete cascade no banco).
          const { error } = await supabase.from('comments').delete().eq('id', commentId)
          if (error) throw new Error(error.message)
        }, () => set(prev))
      },

      subscribeEntryComments(entryId) {
        const apply = (event: 'INSERT' | 'UPDATE' | 'DELETE', row: Partial<DbComment>) => {
          if (!row.id) return
          if (event === 'DELETE') {
            set((s) => mapEntryEverywhere(s, entryId, (e) => (e.comments.some((c) => c.id === row.id) ? { ...e, comments: withoutThread(e.comments, row.id!) } : e)))
          } else if (row.entry_id === entryId) {
            const incoming = dbCommentToStore(row as DbComment)
            set((s) => mapEntryEverywhere(s, entryId, (e) => {
              const exists = e.comments.some((c) => c.id === incoming.id)
              if (event === 'INSERT') return exists ? e : { ...e, comments: [...e.comments, incoming], lastActivityAt: incoming.createdAt }
              return { ...e, comments: e.comments.map((c) => (c.id === incoming.id ? { ...c, text: incoming.text, updatedAt: incoming.updatedAt } : c)) }
            }))
          }
        }
        const channel = supabase
          .channel(`entry-comments:${entryId}`)
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'comments', filter: `entry_id=eq.${entryId}` }, (p) => apply('INSERT', p.new as Partial<DbComment>))
          .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'comments', filter: `entry_id=eq.${entryId}` }, (p) => apply('UPDATE', p.new as Partial<DbComment>))
          // DELETE não aceita filtro por coluna: chega de qualquer comentário; só afeta esta tarefa se o id estiver nela.
          .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'comments' }, (p) => apply('DELETE', p.old as Partial<DbComment>))
          .subscribe()
        return () => { void supabase.removeChannel(channel) }
      },

      // ── Settings ──────────────────────────────────────────────────────────

      updateSettings(patch) {
        const prev = get().settings
        set((s) => ({ settings: { ...s.settings, ...patch } }))
        const globalKeys: (keyof AppSettings)[] = ['holidays', 'holidayNames', 'defaultLanguage', 'dateFormat', 'workdays', 'allowMultipleClientGroups']
        const hasGlobal = (Object.keys(patch) as (keyof AppSettings)[]).some((k) => globalKeys.includes(k))
        if (hasGlobal) {
          sync(async () => syncGlobalSettings(get().settings, getUserId()), () => set({ settings: prev }))
        }
      },

      updateTemplate(template) {
        set((s) => ({
          settings: {
            ...s.settings,
            templates: s.settings.templates.map((t) => (t.id === template.id ? template : t)),
          },
        }))
        saveTemplateRow('project', template)
      },

      createIncidentTemplate(data) {
        const id = uuid()
        set((s) => ({
          settings: { ...s.settings, incidentTemplates: [...s.settings.incidentTemplates, { ...data, id }] },
        }))
        saveTemplateRow('incident', { ...data, id })
        return id
      },

      updateIncidentTemplate(template) {
        set((s) => ({
          settings: {
            ...s.settings,
            incidentTemplates: s.settings.incidentTemplates.map((t) => (t.id === template.id ? template : t)),
          },
        }))
        saveTemplateRow('incident', template)
      },

      deleteIncidentTemplate(id) {
        set((s) => ({
          settings: { ...s.settings, incidentTemplates: s.settings.incidentTemplates.filter((t) => t.id !== id) },
        }))
        sync(async () => {
          const { error } = await supabase.from('app_templates').delete().eq('id', id)
          if (error) throw new Error(error.message)
        })
      },

      async importHolidays(year) {
        const { data, error } = await supabase.from('settings').select('value').eq('key', 'config').maybeSingle()
        if (error) return null
        const saved = (data?.value ?? {}) as Partial<AppSettings>
        const { missing, holidays, holidayNames } = mergeHolidays(year, saved.holidays ?? [], saved.holidayNames ?? {})
        if (missing > 0) {
          const { error: failed } = await supabase.from('settings')
            .upsert({ key: 'config', value: { ...saved, holidays, holidayNames }, updated_at: new Date().toISOString(), updated_by: getUserId() }, { onConflict: 'key' })
          if (failed) return null
        }
        set((s) => ({ settings: { ...s.settings, holidays, holidayNames } }))
        return missing
      },

      addHoliday(date, name) {
        const prev = get().settings
        set((s) => {
          if (s.settings.holidays.includes(date)) return s
          const holidayNames = name
            ? { ...s.settings.holidayNames, [date]: name }
            : s.settings.holidayNames
          return {
            settings: {
              ...s.settings,
              holidays: [...s.settings.holidays, date].sort(),
              holidayNames,
            },
          }
        })
        sync(async () => syncGlobalSettings(get().settings, getUserId()), () => set({ settings: prev }))
      },

      removeHoliday(date) {
        const prev = get().settings
        set((s) => {
          const { [date]: _removed, ...holidayNames } = s.settings.holidayNames
          return {
            settings: {
              ...s.settings,
              holidays: s.settings.holidays.filter((h) => h !== date),
              holidayNames,
            },
          }
        })
        sync(async () => syncGlobalSettings(get().settings, getUserId()), () => set({ settings: prev }))
      },

      // ── Diary — Open Points ───────────────────────────────────────────────

      addOpenPoint(scope, op) {
        const id = uuid()
        const now = new Date().toISOString()
        const newOp: OpenPoint = { ...op, id, comments: [], attachments: [], createdAt: now }
        if (scope.type === 'project') {
          set((s) => ({ projects: mutateProject(s.projects, scope.id, (p) => ({ ...p, openPoints: [...(p.openPoints ?? []), newOp] })) }))
        } else {
          set((s) => ({ incidents: mutateIncident(s.incidents, scope.id, (i) => ({ ...i, openPoints: [...i.openPoints, newOp] })) }))
        }
        sync(async () => {
          const authUser = useAuthStore.getState().user
          const { error } = await supabase.from('open_points').insert({
            id,
            project_id: scope.type === 'project' ? scope.id : null,
            incident_id: scope.type === 'incident' ? scope.id : null,
            title: newOp.title,
            description: newOp.description || newOp.title,
            status: newOp.status,
            priority: newOp.priority,
            owner: newOp.responsible ?? null,
            due_date: newOp.dueDate ?? null,
            linked_entry_id: newOp.linkedEntryId ?? null,
            linked_phase_id: newOp.linkedPhaseId ?? null,
            side: newOp.side ?? null,
            kind: newOp.kind ?? null,
            created_by: authUser?.id ?? null,
            created_by_name: authUser?.user_metadata?.full_name ?? authUser?.email ?? null,
            created_by_avatar: authUser?.user_metadata?.avatar_url ?? null,
            created_at: now,
          })
          if (error) throw new Error(error.message)
        })
      },

      updateOpenPoint(scope, opId, patch) {
        const before = scope.type === 'project'
          ? get().projects.find((p) => p.id === scope.id)?.openPoints?.find((op) => op.id === opId)
          : get().incidents.find((i) => i.id === scope.id)?.openPoints.find((op) => op.id === opId)
        const descriptionChanged = patch.description !== undefined && patch.description !== before?.description
        if (scope.type === 'project') {
          set((s) => ({ projects: mutateProject(s.projects, scope.id, (p) => ({ ...p, openPoints: (p.openPoints ?? []).map((op) => op.id === opId ? { ...op, ...patch } : op) })) }))
        } else {
          set((s) => ({ incidents: mutateIncident(s.incidents, scope.id, (i) => ({ ...i, openPoints: i.openPoints.map((op) => op.id === opId ? { ...op, ...patch } : op) })) }))
        }
        sync(async () => {
          const fields: Record<string, unknown> = {}
          if (patch.title !== undefined) fields.title = patch.title
          if (patch.description !== undefined) fields.description = patch.description
          if (patch.status !== undefined) fields.status = patch.status
          if (patch.priority !== undefined) fields.priority = patch.priority
          if (patch.responsible !== undefined) fields.owner = patch.responsible
          if (patch.dueDate !== undefined) fields.due_date = patch.dueDate
          if (patch.linkedEntryId !== undefined) fields.linked_entry_id = patch.linkedEntryId
          if ('linkedPhaseId' in patch) fields.linked_phase_id = patch.linkedPhaseId ?? null
          if ('side' in patch) fields.side = patch.side ?? null
          if ('kind' in patch) fields.kind = patch.kind ?? null
          if (Object.keys(fields).length === 0) return
          if (descriptionChanged) await resetCollabDoc('openpoint.description', opId)
          const { error } = await supabase.from('open_points').update(fields).eq('id', opId)
          if (error) throw new Error(error.message)
        })
      },

      resolveOpenPoint(scope, opId, resolution) {
        const now = new Date().toISOString()
        const resolvedBy = useAuthStore.getState().user?.id
        const prevProjects = get().projects
        const prevIncidents = get().incidents
        const patchFn = (op: OpenPoint) => op.id === opId ? { ...op, status: 'resolved' as const, resolution, resolvedAt: now, resolvedBy } : op
        if (scope.type === 'project') {
          set((s) => ({ projects: mutateProject(s.projects, scope.id, (p) => ({ ...p, openPoints: (p.openPoints ?? []).map(patchFn) })) }))
        } else {
          set((s) => ({ incidents: mutateIncident(s.incidents, scope.id, (i) => ({ ...i, openPoints: i.openPoints.map(patchFn) })) }))
        }
        sync(async () => {
          const { error } = await supabase.from('open_points').update({
            status: 'resolved', resolution_note: resolution, resolved_at: now, resolved_by: resolvedBy ?? null,
          }).eq('id', opId)
          if (error) throw new Error(error.message)
        }, () => set({ projects: prevProjects, incidents: prevIncidents }))
      },

      deleteOpenPoint(scope, opId) {
        const prevProjects = get().projects
        const prevIncidents = get().incidents
        if (scope.type === 'project') {
          set((s) => ({ projects: mutateProject(s.projects, scope.id, (p) => ({ ...p, openPoints: (p.openPoints ?? []).filter((op) => op.id !== opId) })) }))
        } else {
          set((s) => ({ incidents: mutateIncident(s.incidents, scope.id, (i) => ({ ...i, openPoints: i.openPoints.filter((op) => op.id !== opId) })) }))
        }
        sync(async () => {
          const { error } = await supabase.from('open_points').delete().eq('id', opId)
          if (error) throw new Error(error.message)
        }, () => set({ projects: prevProjects, incidents: prevIncidents }))
      },

      // ── Diary — Meetings ──────────────────────────────────────────────────

      addMeetingLog(projectId, meeting) {
        const id = uuid()
        const now = new Date().toISOString()
        const newMeeting: MeetingLog = { ...meeting, id, comments: [], attachments: [], createdAt: now }
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            meetings: [...(p.meetings ?? []), newMeeting],
          })),
        }))
        sync(async () => {
          const authUser = useAuthStore.getState().user
          const { error } = await supabase.from('meeting_logs').insert({
            id,
            project_id: projectId,
            title: newMeeting.title,
            date: newMeeting.date,
            participants: newMeeting.participants,
            notes: newMeeting.notes ?? null,
            items: newMeeting.items,
            created_by: authUser?.id ?? null,
            created_by_name: authUser?.user_metadata?.full_name ?? authUser?.email ?? null,
            created_by_avatar: authUser?.user_metadata?.avatar_url ?? null,
            created_at: now,
          })
          if (error) throw new Error(error.message)
        })
      },

      updateMeetingLog(projectId, meetingId, patch) {
        const notesChanged = patch.notes !== undefined
          && patch.notes !== get().projects.find((p) => p.id === projectId)?.meetings?.find((m) => m.id === meetingId)?.notes
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            meetings: (p.meetings ?? []).map((m) => m.id === meetingId ? { ...m, ...patch } : m),
          })),
        }))
        sync(async () => {
          const authUser = useAuthStore.getState().user
          const fields: Record<string, unknown> = {}
          if (patch.title !== undefined) fields.title = patch.title
          if (patch.date !== undefined) fields.date = patch.date
          if (patch.participants !== undefined) fields.participants = patch.participants
          if (patch.notes !== undefined) fields.notes = patch.notes
          if (patch.items !== undefined) fields.items = patch.items
          if (Object.keys(fields).length === 0) return
          fields.updated_at = new Date().toISOString()
          fields.updated_by = authUser?.id ?? null
          fields.updated_by_name = authUser?.user_metadata?.full_name ?? authUser?.email ?? null
          if (notesChanged) await resetCollabDoc('meeting.notes', meetingId)
          const { error } = await supabase.from('meeting_logs').update(fields).eq('id', meetingId)
          if (error) throw new Error(error.message)
        })
      },

      deleteMeetingLog(projectId, meetingId) {
        const prev = get().projects
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            meetings: (p.meetings ?? []).filter((m) => m.id !== meetingId),
          })),
        }))
        sync(async () => {
          const { error } = await supabase.from('meeting_logs').delete().eq('id', meetingId)
          if (error) throw new Error(error.message)
        }, () => set({ projects: prev }))
      },

      addMeetingItem(projectId, meetingId, item) {
        const newItem: MeetingItem = { ...item, id: uuid() }
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            meetings: (p.meetings ?? []).map((m) =>
              m.id === meetingId ? { ...m, items: [...m.items, newItem] } : m,
            ),
          })),
        }))
        sync(async () => {
          const meeting = get().projects.find((p) => p.id === projectId)?.meetings?.find((m) => m.id === meetingId)
          if (!meeting) return
          const { error } = await supabase.from('meeting_logs').update({ items: meeting.items }).eq('id', meetingId)
          if (error) throw new Error(error.message)
        })
      },

      updateMeetingItem(projectId, meetingId, itemId, patch) {
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            meetings: (p.meetings ?? []).map((m) =>
              m.id === meetingId
                ? { ...m, items: m.items.map((i) => i.id === itemId ? { ...i, ...patch } : i) }
                : m,
            ),
          })),
        }))
        sync(async () => {
          const meeting = get().projects.find((p) => p.id === projectId)?.meetings?.find((m) => m.id === meetingId)
          if (!meeting) return
          const { error } = await supabase.from('meeting_logs').update({ items: meeting.items }).eq('id', meetingId)
          if (error) throw new Error(error.message)
        })
      },

      deleteMeetingItem(projectId, meetingId, itemId) {
        set((s) => ({
          projects: mutateProject(s.projects, projectId, (p) => ({
            ...p,
            meetings: (p.meetings ?? []).map((m) =>
              m.id === meetingId ? { ...m, items: m.items.filter((i) => i.id !== itemId) } : m,
            ),
          })),
        }))
        sync(async () => {
          const meeting = get().projects.find((p) => p.id === projectId)?.meetings?.find((m) => m.id === meetingId)
          if (!meeting) return
          const { error } = await supabase.from('meeting_logs').update({ items: meeting.items }).eq('id', meetingId)
          if (error) throw new Error(error.message)
        })
      },

      // ── Diary — History ───────────────────────────────────────────────────

      addHistoryEntry(scope, entry) {
        const id = uuid()
        const now = new Date().toISOString()
        const newEntry: HistoryEntry = { ...entry, id, comments: [], createdAt: now }
        if (scope.type === 'project') {
          set((s) => ({ projects: mutateProject(s.projects, scope.id, (p) => ({ ...p, history: [...(p.history ?? []), newEntry] })) }))
        } else {
          set((s) => ({ incidents: mutateIncident(s.incidents, scope.id, (i) => ({ ...i, history: [...i.history, newEntry] })) }))
        }
        sync(() => insertHistoryRow(scope, newEntry))
      },

      updateHistoryEntry(scope, entryId, patch) {
        const before = scope.type === 'project'
          ? get().projects.find((p) => p.id === scope.id)?.history?.find((h) => h.id === entryId)
          : get().incidents.find((i) => i.id === scope.id)?.history.find((h) => h.id === entryId)
        const detailChanged = patch.detail !== undefined && patch.detail !== before?.detail
        if (scope.type === 'project') {
          set((s) => ({ projects: mutateProject(s.projects, scope.id, (p) => ({ ...p, history: (p.history ?? []).map((h) => h.id === entryId ? { ...h, ...patch } : h) })) }))
        } else {
          set((s) => ({ incidents: mutateIncident(s.incidents, scope.id, (i) => ({ ...i, history: i.history.map((h) => h.id === entryId ? { ...h, ...patch } : h) })) }))
        }
        sync(async () => {
          const fields: Record<string, unknown> = {}
          if (patch.title !== undefined) fields.title = patch.title
          if (patch.detail !== undefined) fields.detail = patch.detail
          if (Object.keys(fields).length === 0) return
          if (detailChanged) await resetCollabDoc('history.detail', entryId)
          const { error } = await supabase.from('history').update(fields).eq('id', entryId)
          if (error) throw new Error(error.message)
        })
      },

      deleteHistoryEntry(scope, entryId) {
        const prevProjects = get().projects
        const prevIncidents = get().incidents
        if (scope.type === 'project') {
          set((s) => ({ projects: mutateProject(s.projects, scope.id, (p) => ({ ...p, history: (p.history ?? []).filter((h) => h.id !== entryId) })) }))
        } else {
          set((s) => ({ incidents: mutateIncident(s.incidents, scope.id, (i) => ({ ...i, history: i.history.filter((h) => h.id !== entryId) })) }))
        }
        sync(async () => {
          const { error } = await supabase.from('history').delete().eq('id', entryId)
          if (error) throw new Error(error.message)
        }, () => set({ projects: prevProjects, incidents: prevIncidents }))
      },

      // ── Diary — Comments ──────────────────────────────────────────────────

      addDiaryComment(scope, parentType, parentId, comment) {
        const id = uuid()
        const now = new Date().toISOString()
        const newComment: DiaryComment = { ...comment, id, createdAt: now }
        if (scope.type === 'project') {
          set((s) => ({
            projects: mutateProject(s.projects, scope.id, (p) => {
              if (parentType === 'open_point') {
                return { ...p, openPoints: (p.openPoints ?? []).map((op) => op.id === parentId ? { ...op, comments: [...op.comments, newComment] } : op) }
              }
              if (parentType === 'meeting') {
                return { ...p, meetings: (p.meetings ?? []).map((m) => m.id === parentId ? { ...m, comments: [...m.comments, newComment] } : m) }
              }
              return { ...p, history: (p.history ?? []).map((h) => h.id === parentId ? { ...h, comments: [...h.comments, newComment] } : h) }
            }),
          }))
        } else {
          set((s) => ({
            incidents: mutateIncident(s.incidents, scope.id, (i) => {
              if (parentType === 'open_point') {
                return { ...i, openPoints: i.openPoints.map((op) => op.id === parentId ? { ...op, comments: [...op.comments, newComment] } : op) }
              }
              return { ...i, history: i.history.map((h) => h.id === parentId ? { ...h, comments: [...h.comments, newComment] } : h) }
            }),
          }))
        }
        sync(async () => {
          const { error } = await supabase.from('diary_comments').insert({
            id,
            project_id: scope.type === 'project' ? scope.id : null,
            incident_id: scope.type === 'incident' ? scope.id : null,
            parent_type: parentType,
            parent_id: parentId,
            author_name: newComment.author,
            text: newComment.text,
            created_at: now,
          })
          if (error) throw new Error(error.message)
        })
      },

      deleteDiaryComment(scope, parentType, parentId, commentId) {
        if (scope.type === 'project') {
          set((s) => ({
            projects: mutateProject(s.projects, scope.id, (p) => {
              if (parentType === 'open_point') {
                return { ...p, openPoints: (p.openPoints ?? []).map((op) => op.id === parentId ? { ...op, comments: op.comments.filter((c) => c.id !== commentId) } : op) }
              }
              if (parentType === 'meeting') {
                return { ...p, meetings: (p.meetings ?? []).map((m) => m.id === parentId ? { ...m, comments: m.comments.filter((c) => c.id !== commentId) } : m) }
              }
              return { ...p, history: (p.history ?? []).map((h) => h.id === parentId ? { ...h, comments: h.comments.filter((c) => c.id !== commentId) } : h) }
            }),
          }))
        } else {
          set((s) => ({
            incidents: mutateIncident(s.incidents, scope.id, (i) => {
              if (parentType === 'open_point') {
                return { ...i, openPoints: i.openPoints.map((op) => op.id === parentId ? { ...op, comments: op.comments.filter((c) => c.id !== commentId) } : op) }
              }
              return { ...i, history: i.history.map((h) => h.id === parentId ? { ...h, comments: h.comments.filter((c) => c.id !== commentId) } : h) }
            }),
          }))
        }
        sync(async () => {
          const { error } = await supabase.from('diary_comments').delete().eq('id', commentId)
          if (error) throw new Error(error.message)
        })
      },

      // ── Diary — Attachments ───────────────────────────────────────────────

      addDiaryAttachment(scope, parentType, parentId, attachment) {
        if (scope.type === 'project') {
          set((s) => ({
            projects: mutateProject(s.projects, scope.id, (p) => {
              if (parentType === 'open_point') {
                return { ...p, openPoints: (p.openPoints ?? []).map((op) => op.id === parentId ? { ...op, attachments: [...op.attachments, attachment] } : op) }
              }
              return { ...p, meetings: (p.meetings ?? []).map((m) => m.id === parentId ? { ...m, attachments: [...m.attachments, attachment] } : m) }
            }),
          }))
        } else {
          set((s) => ({
            incidents: mutateIncident(s.incidents, scope.id, (i) => ({
              ...i, openPoints: i.openPoints.map((op) => op.id === parentId ? { ...op, attachments: [...op.attachments, attachment] } : op),
            })),
          }))
        }
      },

      removeDiaryAttachment(scope, parentType, parentId, attachmentId) {
        if (scope.type === 'project') {
          set((s) => ({
            projects: mutateProject(s.projects, scope.id, (p) => {
              if (parentType === 'open_point') {
                return { ...p, openPoints: (p.openPoints ?? []).map((op) => op.id === parentId ? { ...op, attachments: op.attachments.filter((a) => a.id !== attachmentId) } : op) }
              }
              return { ...p, meetings: (p.meetings ?? []).map((m) => m.id === parentId ? { ...m, attachments: m.attachments.filter((a) => a.id !== attachmentId) } : m) }
            }),
          }))
        } else {
          set((s) => ({
            incidents: mutateIncident(s.incidents, scope.id, (i) => ({
              ...i, openPoints: i.openPoints.map((op) => op.id === parentId ? { ...op, attachments: op.attachments.filter((a) => a.id !== attachmentId) } : op),
            })),
          }))
        }
      },

      // ── Clients (Carteira) ────────────────────────────────────────────────

      createClient(data) {
        const id = uuid()
        const now = new Date().toISOString()
        const newClient: Client = {
          id,
          name: data.name,
          country: data.country,
          ploomesLink: data.ploomesLink,
          notes: data.notes,
          status: data.status ?? 'sustentacao_novos_projetos',
          owners: data.owners ?? [],
          csHistory: [],
          createdAt: now,
          fdeOperatorIds: [],
          modelSituation: 'fora_modelo',
          cycleDays: 20,
          wauTarget: 65,
        }
        set((s) => ({ clients: [...s.clients, newClient] }))
        sync(async () => {
          const userId = getUserId()
          const { error } = await supabase.from('clients').insert(storeClientToDb(newClient, userId))
          if (error) throw new Error(error.message)
        }, () => set((s) => ({ clients: s.clients.filter((c) => c.id !== id) })))
        return id
      },

      updateClient(id, patch) {
        const prev = get().clients
        const notesChanged = patch.notes !== undefined && patch.notes !== prev.find((c) => c.id === id)?.notes
        // O nome do cliente também fica copiado nos projetos dele (projects.client, o "cliente principal"): renomear atualiza os dois.
        const renamed = patch.name !== undefined ? patch.name.trim() : undefined
        if (renamed === '') { const { name: _blank, ...rest } = patch; patch = rest }
        const prevProjects = get().projects
        set((s) => ({
          clients: mutateClient(s.clients, id, (c) => ({ ...c, ...patch })),
          projects: renamed ? s.projects.map((p) => (p.clientId === id ? { ...p, client: renamed } : p)) : s.projects,
        }))
        sync(async () => {
          if (notesChanged) await resetCollabDoc('client.notes', id)
          const fields: Record<string, unknown> = {}
          if (patch.name !== undefined) fields.name = renamed
          if (patch.country !== undefined) fields.country = patch.country
          if (patch.ploomesLink !== undefined) fields.ploomes_link = patch.ploomesLink
          if (patch.notes !== undefined) fields.notes = patch.notes
          if (patch.status !== undefined) fields.status = patch.status
          if (patch.owners !== undefined) fields.owners = patch.owners.length > 0 ? patch.owners : null
          if ('fdeOwnerId' in patch) fields.fde_owner_id = patch.fdeOwnerId ?? null
          if (patch.fdeOperatorIds !== undefined) fields.fde_operator_ids = patch.fdeOperatorIds
          if ('squadId' in patch) fields.squad_id = patch.squadId ?? null
          if ('serviceFormat' in patch) fields.service_format = patch.serviceFormat ?? null
          if ('slot' in patch) fields.slot = patch.slot ?? null
          if (patch.modelSituation !== undefined) fields.model_situation = patch.modelSituation
          if (patch.cycleDays !== undefined) fields.cycle_days = patch.cycleDays
          if (patch.cycleDaysChanged !== undefined) fields.cycle_days_changed = patch.cycleDaysChanged
          if (patch.wauTarget !== undefined) fields.wau_target = patch.wauTarget
          if (Object.keys(fields).length === 0) return
          const { error } = await supabase.from('clients').update(fields).eq('id', id)
          if (error) throw new Error(error.message)
          if (renamed) {
            const { error: pe } = await supabase.from('projects').update({ client: renamed }).eq('client_id', id)
            if (pe) throw new Error(pe.message)
          }
        }, () => set({ clients: prev, projects: prevProjects }))
      },

      deleteClient(id) {
        const prev = get().clients
        set((s) => ({ clients: s.clients.filter((c) => c.id !== id) }))
        sync(async () => {
          const { error } = await supabase.from('clients').delete().eq('id', id)
          if (error) throw new Error(error.message)
        }, () => set({ clients: prev }))
      },

      createContact(data) {
        const newContact: ClientContact = {
          id: uuid(),
          name: data.name,
          role: data.role,
          email: data.email,
          phone: data.phone,
          clientIds: data.clientIds ?? [],
          createdAt: new Date().toISOString(),
        }
        set((s) => ({ contacts: [...s.contacts, newContact] }))
        sync(async () => {
          const { error } = await supabase.from('contacts').insert(storeClientContactToDb(newContact))
          if (error) throw new Error(error.message)
          if (newContact.clientIds.length > 0) {
            const links = newContact.clientIds.map((clientId) => ({ contact_id: newContact.id, client_id: clientId }))
            const { error: linkError } = await supabase.from('contact_clients').insert(links)
            if (linkError) throw new Error(linkError.message)
          }
        }, () => set((s) => ({ contacts: s.contacts.filter((c) => c.id !== newContact.id) })))
        return newContact.id
      },

      async createContactNow(data) {
        const contact: ClientContact = {
          id: uuid(), name: data.name, role: data.role, email: data.email, phone: data.phone,
          clientIds: data.clientIds ?? [], createdAt: new Date().toISOString(),
        }
        try {
          const { error } = await supabase.from('contacts').insert(storeClientContactToDb(contact))
          if (error) throw new Error(error.message)
          if (contact.clientIds.length > 0) {
            const { error: linkError } = await supabase.from('contact_clients').insert(contact.clientIds.map((client_id) => ({ contact_id: contact.id, client_id })))
            if (linkError) {
              await supabase.from('contacts').delete().eq('id', contact.id)
              throw new Error(linkError.message)
            }
          }
          set((s) => ({ contacts: [...s.contacts, contact] }))
          return contact
        } catch (err) {
          useToastStore.getState().addToast(err instanceof Error ? err.message : 'Não foi possível criar o contato')
          return null
        }
      },

      updateContact(id, patch) {
        const prev = get().contacts
        set((s) => ({ contacts: s.contacts.map((c) => c.id === id ? { ...c, ...patch } : c) }))
        sync(async () => {
          const fields: Record<string, unknown> = {}
          if (patch.name !== undefined) fields.name = patch.name
          if (patch.role !== undefined) fields.role = patch.role
          if (patch.email !== undefined) fields.email = patch.email
          if (patch.phone !== undefined) fields.phone = patch.phone
          if (Object.keys(fields).length === 0) return
          const { error } = await supabase.from('contacts').update(fields).eq('id', id)
          if (error) throw new Error(error.message)
        }, () => set({ contacts: prev }))
      },

      deleteContact(id) {
        const prev = get().contacts
        set((s) => ({ contacts: s.contacts.filter((c) => c.id !== id) }))
        sync(async () => {
          const { error } = await supabase.from('contacts').delete().eq('id', id)
          if (error) throw new Error(error.message)
        }, () => set({ contacts: prev }))
      },

      linkContactToClient(contactId, clientId) {
        const prev = get().contacts
        set((s) => ({
          contacts: s.contacts.map((c) => c.id === contactId && !c.clientIds.includes(clientId)
            ? { ...c, clientIds: [...c.clientIds, clientId] }
            : c),
        }))
        sync(async () => {
          const { error } = await supabase.from('contact_clients').insert({ contact_id: contactId, client_id: clientId })
          if (error) throw new Error(error.message)
        }, () => set({ contacts: prev }))
      },

      unlinkContactFromClient(contactId, clientId) {
        const prev = get().contacts
        set((s) => ({
          contacts: s.contacts.map((c) => c.id === contactId
            ? { ...c, clientIds: c.clientIds.filter((id) => id !== clientId) }
            : c),
        }))
        sync(async () => {
          const { error } = await supabase.from('contact_clients').delete().eq('contact_id', contactId).eq('client_id', clientId)
          if (error) throw new Error(error.message)
        }, () => set({ contacts: prev }))
      },

      async createClientGroup(name, clientIds) {
        const id = uuid()
        try {
          const { error } = await supabase.from('client_groups').insert({ id, name: normalizeGroupName(name) })
          if (error) throw new Error(error.message)
          if (clientIds.length > 0) {
            const { error: mErr } = await supabase.from('client_group_members').insert(clientIds.map((client_id) => ({ group_id: id, client_id })))
            if (mErr) {
              await supabase.from('client_groups').delete().eq('id', id)   // não deixa um grupo pela metade
              throw new Error(mErr.message)
            }
          }
          await get().loadClientGroups()
          return id
        } catch (err) {
          useToastStore.getState().addToast(err instanceof Error ? err.message : 'Erro ao criar o grupo')
          return null
        }
      },

      async renameClientGroup(id, name) {
        const prev = get().clientGroups
        set((s) => ({ clientGroups: s.clientGroups.map((g) => (g.id === id ? { ...g, name: normalizeGroupName(name) } : g)) }))
        const { error } = await supabase.from('client_groups').update({ name: normalizeGroupName(name) }).eq('id', id)
        if (error) {
          set({ clientGroups: prev })
          useToastStore.getState().addToast(error.message.includes('client_groups_name_uniq') ? 'Já existe um grupo com esse nome.' : error.message)
          return false
        }
        return true
      },

      async deleteClientGroup(id) {
        const { error } = await supabase.from('client_groups').delete().eq('id', id)
        if (error) { useToastStore.getState().addToast(error.message); return false }
        await Promise.all([get().loadClientGroups(), get().loadContacts()])
        return true
      },

      async addClientsToGroup(groupId, clientIds) {
        const { error } = await supabase.from('client_group_members').insert(clientIds.map((client_id) => ({ group_id: groupId, client_id })))
        if (error) { useToastStore.getState().addToast(error.message); return false }
        await Promise.all([get().loadClientGroups(), get().loadContacts()])
        return true
      },

      async removeClientFromGroup(groupId, clientId) {
        const { error } = await supabase.from('client_group_members').delete().eq('group_id', groupId).eq('client_id', clientId)
        if (error) { useToastStore.getState().addToast(error.message); return false }
        await Promise.all([get().loadClientGroups(), get().loadContacts()])
        return true
      },

      async addContactToGroup(groupId, contactId) {
        const { error } = await supabase.from('client_group_contacts').insert({ group_id: groupId, contact_id: contactId })
        if (error) { useToastStore.getState().addToast(error.message); return false }
        await Promise.all([get().loadClientGroups(), get().loadContacts()])
        return true
      },

      async createContactInGroup(groupId, data) {
        const contact: ClientContact = { id: uuid(), name: data.name, role: data.role, email: data.email, phone: data.phone, clientIds: [], createdAt: new Date().toISOString() }
        const { error } = await supabase.from('contacts').insert(storeClientContactToDb(contact))
        if (error) { useToastStore.getState().addToast(error.message); return false }
        const { error: gErr } = await supabase.from('client_group_contacts').insert({ group_id: groupId, contact_id: contact.id })
        if (gErr) {
          await supabase.from('contacts').delete().eq('id', contact.id)   // não deixa o contato solto se o vínculo falhar
          useToastStore.getState().addToast(gErr.message)
          return false
        }
        await Promise.all([get().loadClientGroups(), get().loadContacts()])
        return true
      },

      async removeContactFromGroup(groupId, contactId) {
        const { error } = await supabase.from('client_group_contacts').delete().eq('group_id', groupId).eq('contact_id', contactId)
        if (error) { useToastStore.getState().addToast(error.message); return false }
        await Promise.all([get().loadClientGroups(), get().loadContacts()])
        return true
      },

      addCsAssignment(clientId, assignment) {
        const newAssignment: ClientCsAssignment = { ...assignment, id: uuid() }
        set((s) => ({
          clients: mutateClient(s.clients, clientId, (c) => ({ ...c, csHistory: [...c.csHistory, newAssignment] })),
        }))
        sync(async () => {
          const userId = getUserId()
          const { error } = await supabase.from('client_cs_history').insert(storeCsAssignmentToDb(newAssignment, clientId, userId))
          if (error) throw new Error(error.message)
        })
      },

      updateCsAssignment(clientId, assignmentId, patch) {
        set((s) => ({
          clients: mutateClient(s.clients, clientId, (c) => ({
            ...c,
            csHistory: c.csHistory.map((a) => a.id === assignmentId ? { ...a, ...patch } : a),
          })),
        }))
        sync(async () => {
          const fields: Record<string, unknown> = {}
          if (patch.owner !== undefined) fields.owner = patch.owner
          if (patch.assignedAt !== undefined) fields.assigned_at = patch.assignedAt
          if (patch.note !== undefined) fields.note = patch.note
          if (Object.keys(fields).length === 0) return
          const { error } = await supabase.from('client_cs_history').update(fields).eq('id', assignmentId)
          if (error) throw new Error(error.message)
        })
      },

      removeCsAssignment(clientId, assignmentId) {
        const prev = get().clients
        set((s) => ({
          clients: mutateClient(s.clients, clientId, (c) => ({ ...c, csHistory: c.csHistory.filter((a) => a.id !== assignmentId) })),
        }))
        sync(async () => {
          const { error } = await supabase.from('client_cs_history').delete().eq('id', assignmentId)
          if (error) throw new Error(error.message)
        }, () => set({ clients: prev }))
      },

      // ── Playbook de OE ─────────────────────────────────────────────────────

      async loadPlaybook() {
        // Cada leitura falha sozinha (ex.: migração ainda não aplicada) sem derrubar as outras.
        const [sq, sm, cy, pc, tl] = await Promise.all([
          supabase.from('squads').select('*').order('name'),
          supabase.from('squad_members').select('squad_id, user_id'),
          supabase.from('project_cycles').select('*').order('number'),
          supabase.from('project_contacts').select('*'),
          supabase.from('incident_time_logs').select('*').order('date', { ascending: false }),
        ])
        set({
          squads: (sq.data ?? []).map((r) => ({ id: r.id, name: r.name })),
          squadMembers: (sm.data ?? []) as DbSquadMember[],
          projectCycles: (cy.data ?? []).map(dbCycleToStore),
          projectContacts: (pc.data ?? []).map((r) => ({ projectId: r.project_id, contactId: r.contact_id, role: r.role, receivesSurvey: r.receives_survey })),
          incidentTimeLogs: (tl.data ?? []).map((r) => ({
            id: r.id, incidentId: r.incident_id, userId: r.user_id ?? undefined, date: r.date, hours: Number(r.hours), note: r.note ?? undefined, createdAt: r.created_at,
          })),
        })
        await get().loadTemplates()
      },

      async loadTemplates() {
        const { data, error } = await supabase.from('app_templates').select('*')
        if (error) return // tabela ainda não existe: segue com os templates locais
        const rows = data ?? []
        const userId = getUserId()
        const local = get().settings
        const projectRows = rows.filter((r) => r.kind === 'project').map((r) => r.data as ProjectTemplate)
        const incidentRows = rows.filter((r) => r.kind === 'incident').map((r) => r.data as IncidentTemplate)
        // Primeira vez: o banco recebe os templates deste navegador (com as edições locais). Depois, o banco manda.
        let templates = projectRows.length > 0 ? projectRows : local.templates
        // Tipos novos (frente, diagnóstico de conta) entram com o template padrão se ainda não houver.
        const missing = DEFAULT_TEMPLATES.filter((d) => !templates.some((t) => t.type === d.type))
        templates = [...templates, ...missing]
        const toSeed = projectRows.length > 0 ? missing : templates
        const incidentTemplates = incidentRows.length > 0 ? incidentRows : local.incidentTemplates
        const incidentSeed = incidentRows.length > 0 ? [] : local.incidentTemplates
        set((st) => ({ settings: { ...st.settings, templates, incidentTemplates } }))
        const seed = [
          ...toSeed.map((t) => ({ id: t.id, kind: 'project', data: t, updated_by: userId })),
          ...incidentSeed.map((t) => ({ id: t.id, kind: 'incident', data: t, updated_by: userId })),
        ]
        if (seed.length) await supabase.from('app_templates').upsert(seed)
      },

      async createSquad(name) {
        const clean = name.trim()
        if (!clean) return
        const { data, error } = await supabase.from('squads').insert({ name: clean, created_by: getUserId() }).select().single()
        if (error) { useToastStore.getState().addToast(error.message); return }
        set((st) => ({ squads: [...st.squads, { id: data.id, name: data.name }].sort((a, b) => a.name.localeCompare(b.name)) }))
        return data.id as string
      },

      async renameSquad(id, name) {
        const clean = name.trim()
        const before = get().squads.find((q) => q.id === id)?.name
        if (!clean || before === undefined || clean === before) return
        const setName = (value: string) => set((st) => ({
          squads: st.squads.map((q) => (q.id === id ? { ...q, name: value } : q)).sort((a, b) => a.name.localeCompare(b.name)),
        }))
        setName(clean)
        const { error } = await supabase.from('squads').update({ name: clean }).eq('id', id)
        if (error) {
          setName(before)
          useToastStore.getState().addToast(error.code === '23505' ? 'Já existe um squad com esse nome.' : error.message)
        }
      },

      async setSquadClients(squadId, clientIds) {
        const before = new Map(get().clients.map((c) => [c.id, c.squadId]))
        const add = clientIds.filter((id) => before.has(id) && before.get(id) !== squadId)
        const remove = [...before].filter(([id, q]) => q === squadId && !clientIds.includes(id)).map(([id]) => id)
        const place = (ids: string[], squadOf: (id: string) => string | undefined) =>
          set((st) => ({ clients: st.clients.map((c) => (ids.includes(c.id) ? { ...c, squadId: squadOf(c.id) } : c)) }))
        const save = async (ids: string[], value: string | null) => {
          if (!ids.length) return
          place(ids, () => value ?? undefined)
          const { error } = await supabase.from('clients').update({ squad_id: value }).in('id', ids)
          if (error) { place(ids, (id) => before.get(id)); useToastStore.getState().addToast(error.message) }
        }
        await save(add, squadId)
        await save(remove, null)
      },

      async deleteSquad(id) {
        const prev = get().squads
        const prevClients = get().clients
        const prevMembers = get().squadMembers
        set((st) => ({
          squadMembers: st.squadMembers.filter((m) => m.squad_id !== id),
          squads: st.squads.filter((q) => q.id !== id),
          clients: st.clients.map((c) => (c.squadId === id ? { ...c, squadId: undefined } : c)),
        }))
        const { error } = await supabase.from('squads').delete().eq('id', id)
        if (error) { set({ squads: prev, clients: prevClients, squadMembers: prevMembers }); useToastStore.getState().addToast(error.message) }
      },

      async setSquadPeople(squadId, userIds) {
        const current = get().squadMembers.filter((m) => m.squad_id === squadId).map((m) => m.user_id)
        await saveSquadMembers(
          userIds.filter((u) => !current.includes(u)).map((user_id) => ({ squad_id: squadId, user_id })),
          current.filter((u) => !userIds.includes(u)).map((user_id) => ({ squad_id: squadId, user_id })),
        )
      },

      async setPersonSquads(userId, squadIds) {
        const current = get().squadMembers.filter((m) => m.user_id === userId).map((m) => m.squad_id)
        await saveSquadMembers(
          squadIds.filter((q) => !current.includes(q)).map((squad_id) => ({ squad_id, user_id: userId })),
          current.filter((q) => !squadIds.includes(q)).map((squad_id) => ({ squad_id, user_id: userId })),
        )
      },

      async updateProfileFunctions(id, functions) {
        const prev = get().teamDirectory
        set((st) => ({ teamDirectory: st.teamDirectory.map((p) => (p.id === id ? { ...p, functions } : p)) }))
        const { error } = await supabase.from('profiles').update({ functions }).eq('id', id)
        if (error) { set({ teamDirectory: prev }); useToastStore.getState().addToast(error.message) }
      },

      createCycle(projectId, startDate) {
        const project = get().projects.find((p) => p.id === projectId)
        if (!project) return ''
        const { settings, clients, projectCycles } = get()
        const client = clients.find((c) => c.id === project.clientIds[0])
        const days = client?.cycleDays ?? 20
        const holidays = parseHolidays(settings.holidays)
        const start = parseISO(startDate)
        const endDate = toISODate(addWorkdays(start, days - 1, holidays, settings.workdays))
        const number = projectCycles.filter((c) => c.projectId === projectId).reduce((m, c) => Math.max(m, c.number), 0) + 1
        const cycle: ProjectCycle = { id: uuid(), projectId, number, startDate, endDate, status: 'planned' }

        // Ritos do ciclo numa fase própria (criada na primeira vez).
        const existingPhase = project.phases.find((ph) => !ph.isUnassigned && ph.name === CYCLE_PHASE_NAME)
        const phaseId = existingPhase?.id ?? uuid()
        const owners: EntryOwner[] | undefined = project.pmMemberId
          ? [{ id: uuid(), type: 'member', memberId: project.pmMemberId, name: project.pm, kind: 'executor' }]
          : undefined
        const before = (n: number) => toISODate(addWorkdays(parseISO(endDate), -n, holidays, settings.workdays))
        const mk = (order: number, name: string, type: 'task' | 'milestone', from: string, to: string): Entry => ({
          id: uuid(), type, name: `Ciclo ${number} · ${name}`, responsible: project.pm, owners, dependsOn: [], isCritical: false,
          ...(type === 'task' ? { plannedStart: from, plannedEnd: to, durationDays: Math.max(1, workdaysBetween(parseISO(from), parseISO(to), holidays, settings.workdays) + 1) } : { plannedDate: from }),
          riskFlag: 'none', status: 'pending', subtasks: [], comments: [], links: [], order, cycleId: cycle.id,
        })
        const base = existingPhase?.entries.length ?? 0
        const entries: Entry[] = [
          mk(base, 'Plano aprovado pelo cliente', 'milestone', startDate, startDate),
          mk(base + 1, 'Documento de avanço', 'task', before(2), endDate),
          mk(base + 2, 'Medir indicadores de valor', 'task', before(1), endDate),
          mk(base + 3, 'Enviar pesquisa de satisfação', 'task', endDate, endDate),
          mk(base + 4, 'Fechamento do ciclo', 'milestone', endDate, endDate),
        ]
        const prevProjects = get().projects
        const prevCycles = get().projectCycles
        set((st) => ({
          projectCycles: [...st.projectCycles, cycle],
          projects: mutateProject(st.projects, projectId, (p) => refreshCriticalPath({
            ...p,
            phases: existingPhase
              ? p.phases.map((ph) => (ph.id === phaseId ? { ...ph, entries: [...ph.entries, ...entries] } : ph))
              : [...p.phases, { id: phaseId, name: CYCLE_PHASE_NAME, order: p.phases.length, entries }],
          })),
        }))
        sync(async () => {
          const userId = getUserId()
          const { error } = await supabase.from('project_cycles').insert({
            id: cycle.id, project_id: projectId, number, start_date: startDate, end_date: endDate, status: 'planned', created_by: userId,
          })
          if (error) throw new Error(error.message)
          if (!existingPhase) {
            const { error: pe } = await supabase.from('phases').insert({
              id: phaseId, project_id: projectId, name: CYCLE_PHASE_NAME, order: project.phases.length, created_at: new Date().toISOString(),
            })
            if (pe) throw new Error(pe.message)
          }
          const { error: ee } = await supabase.from('entries').insert(entries.map((e) => storeEntryToDb(e, phaseId, projectId, userId)))
          if (ee) throw new Error(ee.message)
        }, () => set({ projects: prevProjects, projectCycles: prevCycles }))
        return cycle.id
      },

      async updateCycle(id, patch) {
        const prev = get().projectCycles
        const current = prev.find((c) => c.id === id)
        if (!current) return false
        const next = { ...current, ...patch }
        if (next.status === 'in_progress' && !next.planAcceptedAt) {
          useToastStore.getState().addToast('Registre o aceite do plano antes de iniciar o ciclo.')
          return false
        }
        set((st) => ({ projectCycles: st.projectCycles.map((c) => (c.id === id ? next : c)) }))
        const fields: Record<string, unknown> = {}
        if (patch.status !== undefined) fields.status = patch.status
        if ('planAcceptedAt' in patch) fields.plan_accepted_at = patch.planAcceptedAt ?? null
        if ('planAcceptedBy' in patch) fields.plan_accepted_by = patch.planAcceptedBy ?? null
        if ('billed' in patch) fields.billed = patch.billed ?? null
        if ('allocation' in patch) fields.allocation = patch.allocation ?? null
        if ('contractRef' in patch) fields.contract_ref = patch.contractRef ?? null
        if ('outcome' in patch) fields.outcome = patch.outcome ?? null
        if ('clientDecision' in patch) fields.client_decision = patch.clientDecision ?? null
        if ('closingNote' in patch) fields.closing_note = patch.closingNote ?? null
        if ('closedAt' in patch) fields.closed_at = patch.closedAt ?? null
        if (Object.keys(fields).length === 0) return true
        const { error } = await supabase.from('project_cycles').update(fields).eq('id', id)
        if (error) {
          set({ projectCycles: prev })
          useToastStore.getState().addToast(error.message)
          return false
        }
        return true
      },

      deleteCycle(id) {
        const prev = get().projectCycles
        const prevProjects = get().projects
        set((st) => ({
          projectCycles: st.projectCycles.filter((c) => c.id !== id),
          // As tarefas ficam no projeto, só saem do ciclo (o banco faz o mesmo: on delete set null).
          projects: st.projects.map((p) => ({
            ...p,
            phases: p.phases.map((ph) => ({ ...ph, entries: ph.entries.map((e) => (e.cycleId === id ? { ...e, cycleId: undefined } : e)) })),
          })),
        }))
        sync(async () => {
          const { error } = await supabase.from('project_cycles').delete().eq('id', id)
          if (error) throw new Error(error.message)
        }, () => set({ projectCycles: prev, projects: prevProjects }))
      },

      setProjectContact(contact) {
        const prev = get().projectContacts
        set((st) => ({
          projectContacts: [
            ...st.projectContacts.filter((c) => !(c.projectId === contact.projectId && c.contactId === contact.contactId)),
            contact,
          ],
        }))
        sync(async () => {
          const { error } = await supabase.from('project_contacts').upsert({
            project_id: contact.projectId, contact_id: contact.contactId, role: contact.role, receives_survey: contact.receivesSurvey,
          })
          if (error) throw new Error(error.message)
        }, () => set({ projectContacts: prev }))
      },

      removeProjectContact(projectId, contactId) {
        const prev = get().projectContacts
        set((st) => ({ projectContacts: st.projectContacts.filter((c) => !(c.projectId === projectId && c.contactId === contactId)) }))
        sync(async () => {
          const { error } = await supabase.from('project_contacts').delete().eq('project_id', projectId).eq('contact_id', contactId)
          if (error) throw new Error(error.message)
        }, () => set({ projectContacts: prev }))
      },

      addTimeLog(log) {
        const row: IncidentTimeLog = { ...log, id: uuid(), createdAt: new Date().toISOString() }
        const prev = get().incidentTimeLogs
        set((st) => ({ incidentTimeLogs: [row, ...st.incidentTimeLogs] }))
        sync(async () => {
          const { error } = await supabase.from('incident_time_logs').insert({
            id: row.id, incident_id: row.incidentId, user_id: row.userId ?? null, date: row.date, hours: row.hours, note: row.note ?? null, created_by: getUserId(),
          })
          if (error) throw new Error(error.message)
        }, () => set({ incidentTimeLogs: prev }))
      },

      deleteTimeLog(id) {
        const prev = get().incidentTimeLogs
        set((st) => ({ incidentTimeLogs: st.incidentTimeLogs.filter((l) => l.id !== id) }))
        sync(async () => {
          const { error } = await supabase.from('incident_time_logs').delete().eq('id', id)
          if (error) throw new Error(error.message)
        }, () => set({ incidentTimeLogs: prev }))
      },

      evolveIncident(incidentId, evolution, newProject) {
        const incident = get().incidents.find((i) => i.id === incidentId)
        if (!incident) return undefined
        let projectId = evolution.projectId
        if (evolution.decision === 'new_project' && newProject) {
          projectId = get().createProject({
            name: newProject.name,
            type: 'frente',
            pm: newProject.pm,
            pmMemberId: newProject.pmMemberId,
            language: get().settings.defaultLanguage,
            clientIds: incident.clientIds,
            overview: incident.description ? `Origem: solicitação "${incident.title}".\n\n${incident.description}` : `Origem: solicitação "${incident.title}".`,
          })
        }
        const record: IncidentEvolution = { ...evolution, projectId, at: new Date().toISOString(), byId: getUserId() }
        get().updateIncident(incidentId, { evolution: record, requestType: 'evolucao' })
        if (projectId && !incident.projectIds.includes(projectId)) {
          const pid = projectId
          // O projeto novo é gravado em paralelo: liga a solicitação a ele só depois que existir no banco.
          ;(async () => {
            for (let i = 0; i < 40 && get().projectSaving; i++) await new Promise((r) => setTimeout(r, 250))
            if (get().projects.some((p) => p.id === pid)) get().linkIncidentProject(incidentId, pid)
          })()
        }
        const labels: Record<IncidentEvolution['decision'], string> = {
          new_project: 'Evoluída: projeto novo aberto',
          existing_project: 'Evoluída: levada para um projeto existente',
          declined: 'Evolução recusada',
          postponed: 'Evolução adiada',
        }
        get().addHistoryEntry({ type: 'incident', id: incidentId }, {
          event: 'note', title: labels[evolution.decision], detail: evolution.note, isManualNote: false,
        })
        return projectId
      },

      // ── Incidents (Sustentação) ────────────────────────────────────────────

      createIncident(data) {
        const id = uuid()
        const now = new Date().toISOString()
        let mirror: Entry | undefined
        if (data.mirrorTask) {
          const { user, profile } = useAuthStore.getState()
          const me: EntryOwner | undefined = user?.id ? { id: uuid(), type: 'member', memberId: user.id, name: profile?.name ?? user.email ?? '' } : undefined
          const { settings } = get()
          mirror = buildMirrorTask(
            { title: data.title, description: data.description, owner: data.owner, deadline: data.deadline },
            { id: uuid(), today: localTodayISO(), holidays: settings.holidays, workdays: settings.workdays, fallbackOwner: me, nowIso: now },
          )
        }
        const newIncident: Incident = {
          id,
          requestType: data.requestType,
          categories: data.categories ?? [],
          channel: data.channel,
          requesterContactId: data.requesterContactId,
          title: data.title,
          description: data.description,
          owner: data.owner,
          status: 'open',
          statusChangedAt: now,
          priority: data.priority,
          impact: data.impact,
          deadline: data.deadline,
          clientIds: data.clientIds ?? [],
          projectIds: data.projectIds ?? [],
          stakeholders: [],
          entries: mirror ? [mirror] : [],
          openPoints: [],
          history: [],
          createdAt: now,
        }
        set((s) => ({ incidents: [...s.incidents, newIncident] }))
        sync(async () => {
          const userId = getUserId()
          const { error } = await supabase.from('incidents').insert(storeIncidentToDb(newIncident, userId))
          if (error) throw new Error(error.message)
          if (newIncident.clientIds.length > 0) {
            await supabase.from('incident_clients').insert(newIncident.clientIds.map((clientId) => ({ incident_id: id, client_id: clientId })))
          }
          if (newIncident.projectIds.length > 0) {
            await supabase.from('incident_projects').insert(newIncident.projectIds.map((projectId) => ({ incident_id: id, project_id: projectId })))
          }
          // Depois do incidente gravado (a tarefa aponta para ele), na mesma sequência.
          if (mirror) {
            const { error: me } = await supabase.from('entries').insert(storeEntryToDb(mirror, null, null, userId, id))
            if (me) {
              // O incidente já está gravado: só a tarefa-espelho sai da memória, e a pessoa é avisada.
              set((s) => ({ incidents: mutateIncident(s.incidents, id, (i) => ({ ...i, entries: i.entries.filter((e) => e.id !== mirror!.id) })) }))
              useToastStore.getState().addToast(`Incidente criado, mas a tarefa-espelho não pôde ser criada: ${me.message}`)
            }
          }
        }, () => set((s) => ({ incidents: s.incidents.filter((i) => i.id !== id) })))
        return id
      },

      updateIncident(id, patch) {
        const prev = get().incidents
        const descriptionChanged = patch.description !== undefined && patch.description !== prev.find((i) => i.id === id)?.description
        set((s) => ({ incidents: mutateIncident(s.incidents, id, (i) => ({ ...i, ...patch })) }))
        sync(async () => {
          if (descriptionChanged) await resetCollabDoc('incident.description', id)
          const fields: Record<string, unknown> = {}
          if (patch.title !== undefined) fields.title = patch.title
          if (patch.description !== undefined) fields.description = patch.description
          if (patch.owner !== undefined) fields.owner = patch.owner
          if (patch.priority !== undefined) fields.priority = patch.priority
          if (patch.impact !== undefined) fields.impact = patch.impact
          if (patch.deadline !== undefined) fields.deadline = patch.deadline
          if ('requestType' in patch) fields.request_type = patch.requestType ?? null
          if (patch.categories !== undefined) fields.categories = patch.categories
          if ('channel' in patch) fields.channel = patch.channel ?? null
          if ('requesterContactId' in patch) fields.requester_contact_id = patch.requesterContactId ?? null
          if ('evolution' in patch) fields.evolution = patch.evolution ?? null
          if (Object.keys(fields).length === 0) return
          fields.updated_at = new Date().toISOString()
          fields.updated_by = getUserId()
          const { error } = await supabase.from('incidents').update(fields).eq('id', id)
          if (error) throw new Error(error.message)
        }, () => set({ incidents: prev }))
      },

      deleteIncident(id) {
        const prev = get().incidents
        set((s) => ({ incidents: s.incidents.filter((i) => i.id !== id) }))
        sync(async () => {
          const { error } = await supabase.from('incidents').delete().eq('id', id)
          if (error) throw new Error(error.message)
        }, () => set({ incidents: prev }))
      },

      updateIncidentStatus(id, status) {
        const now = new Date().toISOString()
        const current = get().incidents.find((i) => i.id === id)
        const enteringResolved = (status === 'resolved' || status === 'closed') && !current?.resolvedAt
        set((s) => ({
          incidents: mutateIncident(s.incidents, id, (i) => ({
            ...i,
            status,
            statusChangedAt: now,
            // First time entering resolved/closed: stamp resolvedAt. Never cleared on reopen.
            resolvedAt: enteringResolved ? now : i.resolvedAt,
          })),
        }))
        sync(async () => {
          const fields: Record<string, unknown> = { status, status_changed_at: now }
          if (enteringResolved) fields.resolved_at = now
          const { error } = await supabase.from('incidents').update(fields).eq('id', id)
          if (error) throw new Error(error.message)
        })
        // Entrou em Resolvido/Fechado e ainda há tarefas abertas: pergunta se também devem ser concluídas.
        if (current && isClosingIncidentStatus(status) && !isClosingIncidentStatus(current.status)) {
          const updated = get().incidents.find((i) => i.id === id)
          if (updated && openTasksOfIncident(updated).length > 0) get().enqueueCloseOut({ kind: 'incident', id })
        }
        if (current) {
          get().addHistoryEntry({ type: 'incident', id }, { event: 'status_changed', title: current.title, detail: status })
          const statusLabel: Record<IncidentStatus, string> = {
            open: 'Aberto', in_progress: 'Em andamento', waiting_on_client: 'Aguardando cliente', resolved: 'Resolvido', closed: 'Fechado',
          }
          const recipients = new Set<string>()
          if (current.owner?.type === 'member' && current.owner.memberId) recipients.add(current.owner.memberId)
          for (const s of current.stakeholders) if (s.type === 'member' && s.memberId) recipients.add(s.memberId)
          for (const memberId of recipients) {
            notifyUser(memberId, `Incidente "${current.title}" mudou para ${statusLabel[status]}`, `/support/${id}`)
          }
        }
      },

      renameIncident(id, title) {
        const prev = get().incidents
        const oldTitle = prev.find((i) => i.id === id)?.title
        const trimmed = title.trim()
        if (!trimmed || trimmed === oldTitle) return
        set((s) => ({
          incidents: mutateIncident(s.incidents, id, (i) => ({ ...i, title: trimmed })),
        }))
        get().addHistoryEntry({ type: 'incident', id }, { event: 'name_changed', title: trimmed, detail: oldTitle })
        sync(async () => {
          const { error } = await supabase
            .from('incidents')
            .update({ title: trimmed, updated_at: new Date().toISOString(), updated_by: getUserId() })
            .eq('id', id)
          if (error) throw new Error(error.message)
        }, () => set({ incidents: prev }))
      },

      linkIncidentClient(incidentId, clientId) {
        set((s) => ({
          incidents: mutateIncident(s.incidents, incidentId, (i) =>
            i.clientIds.includes(clientId) ? i : { ...i, clientIds: [...i.clientIds, clientId] }),
        }))
        sync(async () => {
          const { error } = await supabase.from('incident_clients').insert({ incident_id: incidentId, client_id: clientId })
          if (error) throw new Error(error.message)
        })
      },

      unlinkIncidentClient(incidentId, clientId) {
        set((s) => ({
          incidents: mutateIncident(s.incidents, incidentId, (i) => ({ ...i, clientIds: i.clientIds.filter((id) => id !== clientId) })),
        }))
        sync(async () => {
          const { error } = await supabase.from('incident_clients').delete().eq('incident_id', incidentId).eq('client_id', clientId)
          if (error) throw new Error(error.message)
        })
      },

      linkIncidentProject(incidentId, projectId) {
        set((s) => ({
          incidents: mutateIncident(s.incidents, incidentId, (i) =>
            i.projectIds.includes(projectId) ? i : { ...i, projectIds: [...i.projectIds, projectId] }),
        }))
        sync(async () => {
          const { error } = await supabase.from('incident_projects').insert({ incident_id: incidentId, project_id: projectId })
          if (error) throw new Error(error.message)
        })
      },

      unlinkIncidentProject(incidentId, projectId) {
        set((s) => ({
          incidents: mutateIncident(s.incidents, incidentId, (i) => ({ ...i, projectIds: i.projectIds.filter((id) => id !== projectId) })),
        }))
        sync(async () => {
          const { error } = await supabase.from('incident_projects').delete().eq('incident_id', incidentId).eq('project_id', projectId)
          if (error) throw new Error(error.message)
        })
      },

      addIncidentStakeholder(incidentId, owner) {
        set((s) => ({
          incidents: mutateIncident(s.incidents, incidentId, (i) => ({ ...i, stakeholders: [...i.stakeholders, owner] })),
        }))
        sync(async () => {
          const { error } = await supabase.from('incident_stakeholders').insert({ id: owner.id, incident_id: incidentId, owner })
          if (error) throw new Error(error.message)
        })
        if (owner.type === 'member' && owner.memberId) {
          const incident = get().incidents.find((i) => i.id === incidentId)
          notifyUser(owner.memberId, `Você foi adicionado como stakeholder em "${incident?.title ?? 'um incidente'}"`, `/support/${incidentId}`)
        }
      },

      removeIncidentStakeholder(incidentId, ownerId) {
        set((s) => ({
          incidents: mutateIncident(s.incidents, incidentId, (i) => ({ ...i, stakeholders: i.stakeholders.filter((o) => o.id !== ownerId) })),
        }))
        sync(async () => {
          const { error } = await supabase.from('incident_stakeholders').delete().eq('id', ownerId)
          if (error) throw new Error(error.message)
        })
      },

      // ── Incident entries (Tasks) ──────────────────────────────────────────

      addIncidentEntry(incidentId, entryData) {
        const entryId = uuid()
        const prev = get().incidents
        set((s) => ({
          incidents: mutateIncident(s.incidents, incidentId, (i) =>
            refreshIncidentCriticalPath({
              ...i,
              entries: [...i.entries, { ...entryData, id: entryId, isCritical: false, subtasks: [], comments: [], links: [] }],
            }),
          ),
        }))
        sync(async () => {
          const userId = getUserId()
          const incident = get().incidents.find((i) => i.id === incidentId)
          const entry = incident?.entries.find((e) => e.id === entryId)
          if (!entry) return
          const { error } = await supabase.from('entries').insert(storeEntryToDb(entry, null, null, userId, incidentId))
          if (error) throw new Error(error.message)
        }, () => set({ incidents: prev }))
      },

      updateIncidentEntry(incidentId, entryId, patch) {
        const prev = get().incidents
        const prevEntry = prev.find((i) => i.id === incidentId)?.entries.find((e) => e.id === entryId)
        set((s) => ({
          incidents: mutateIncident(s.incidents, incidentId, (i) =>
            refreshIncidentCriticalPath({
              ...i,
              entries: i.entries.map((e) => e.id === entryId
                ? { ...e, ...patch, ...applyStatusTransitionDates(e, patch), lastActivityAt: new Date().toISOString() }
                : e),
            }),
          ),
        }))
        sync(async () => {
          const incident = get().incidents.find((i) => i.id === incidentId)
          if (!incident) return
          await dbSyncIncidentEntry(incident, entryId, getUserId())
        }, () => set({ incidents: prev }))
        if (patch.owners) {
          const entryName = patch.name ?? prevEntry?.name ?? 'uma tarefa'
          notifyNewOwners(prevEntry?.owners, patch.owners, `Você foi adicionado como responsável em "${entryName}"`, taskLink({ incidentId }, entryId))
        }
        if (patch.status) {
          const entryName = patch.name ?? prevEntry?.name ?? 'uma tarefa'
          notifyValidatorOnValidationEntry(prevEntry?.status, patch.status, patch.owners ?? prevEntry?.owners, entryName, taskLink({ incidentId }, entryId))
        }
      },

      deleteIncidentEntry(incidentId, entryId) {
        const prev = get().incidents
        set((s) => ({
          incidents: mutateIncident(s.incidents, incidentId, (i) =>
            refreshIncidentCriticalPath({ ...i, entries: i.entries.filter((e) => e.id !== entryId) }),
          ),
        }))
        sync(async () => {
          const { error } = await supabase.from('entries').delete().eq('id', entryId)
          if (error) throw new Error(error.message)
        }, () => set({ incidents: prev }))
      },

      updateIncidentEntryStatus(incidentId, entryId, status) {
        const nowTs = new Date().toISOString()
        const prev = get().incidents
        const prevEntry = prev.find((i) => i.id === incidentId)?.entries.find((e) => e.id === entryId)
        set((s) => ({
          incidents: mutateIncident(s.incidents, incidentId, (i) => ({
            ...i,
            entries: i.entries.map((e) => {
              if (e.id !== entryId) return e
              const patch: Partial<Entry> = { status, statusOverride: true, lastActivityAt: nowTs }
              return { ...e, ...patch, ...applyStatusTransitionDates(e, patch) }
            }),
          })),
        }))
        if (prevEntry) notifyValidatorOnValidationEntry(prevEntry.status, status, prevEntry.owners, prevEntry.name, taskLink({ incidentId }, entryId))
        sync(async () => {
          const incident = get().incidents.find((i) => i.id === incidentId)
          if (!incident) return
          await dbSyncIncidentEntry(incident, entryId, getUserId())
        }, () => set({ incidents: prev }))
      },

      changeIncidentEntryDate(incidentId, entryId, field, value) {
        const incident = get().incidents.find((i) => i.id === incidentId)
        if (!incident) return
        const { settings } = get()
        const prev = get().incidents

        const newPhases = applyIsCritical(
          applyDateChange({ phases: [{ id: '_incident', name: '', order: 0, entries: incident.entries }] }, entryId, field, value, settings.holidays),
        )
        const today = new Date().toISOString().split('T')[0]
        const nowTs = new Date().toISOString()
        // Only the directly-edited entry counts as activity — cascade-shifted
        // dependents keep their own lastActivityAt untouched.
        const updatedEntries = (newPhases[0]?.entries ?? []).map((e) => {
          const withStatus = applyAutoStatus(e, today)
          return withStatus.id === entryId ? { ...withStatus, lastActivityAt: nowTs } : withStatus
        })

        set((s) => ({
          incidents: mutateIncident(s.incidents, incidentId, (i) => ({ ...i, entries: updatedEntries })),
        }))
        sync(async () => {
          const updated = get().incidents.find((i) => i.id === incidentId)
          if (!updated) return
          await dbSyncAllIncidentEntries(updated, getUserId())
        }, () => set({ incidents: prev }))
      },

      // ── Standalone tasks ─────────────────────────────────────────────────

      addStandaloneTask(entryData) {
        const entryId = uuid()
        const prev = get().standaloneTasks
        const newEntry: Entry = { ...normalizeEntryClients(entryData), id: entryId, isCritical: false, subtasks: [], comments: [], links: [] }
        set({ standaloneTasks: refreshStandaloneCriticalPath([...prev, newEntry]) })
        sync(async () => {
          const userId = getUserId()
          const { error } = await supabase.from('entries').insert(storeEntryToDb(newEntry, null, null, userId))
          if (error) throw new Error(error.message)
        }, () => set({ standaloneTasks: prev }))
      },

      updateStandaloneTask(entryId, rawPatch) {
        const patch = normalizeEntryClients(rawPatch)
        const prev = get().standaloneTasks
        set({
          standaloneTasks: refreshStandaloneCriticalPath(
            prev.map((e) => (e.id === entryId
              ? { ...e, ...patch, ...applyStatusTransitionDates(e, patch), lastActivityAt: new Date().toISOString() }
              : e)),
          ),
        })
        sync(async () => {
          await dbSyncStandaloneEntry(get().standaloneTasks, entryId, getUserId())
        }, () => set({ standaloneTasks: prev }))
      },

      enqueueCloseOut(target) {
        set((s) => (s.closeOutQueue.some((t) => t.kind === target.kind && t.id === target.id) ? s : { closeOutQueue: [...s.closeOutQueue, target] }))
      },

      dismissCloseOut() {
        set((s) => ({ closeOutQueue: s.closeOutQueue.slice(1) }))
      },

      completeTasks(target, entryIds) {
        const today = localTodayISO()
        const nowTs = new Date().toISOString()
        const ids = new Set(entryIds)
        const complete = (e: Entry): Entry =>
          ids.has(e.id) && e.status !== 'done'
            ? { ...e, status: 'done', statusOverride: true, actualEnd: today, lastActivityAt: nowTs }
            : e
        const prevProjects = get().projects
        const prevIncidents = get().incidents
        set((s) => ({
          closeOutQueue: s.closeOutQueue.filter((t) => !(t.kind === target.kind && t.id === target.id)),
          projects: target.kind === 'project'
            ? mutateProject(s.projects, target.id, (p) => ({ ...p, phases: p.phases.map((ph) => ({ ...ph, entries: ph.entries.map(complete) })) }))
            : s.projects,
          incidents: target.kind === 'incident'
            ? mutateIncident(s.incidents, target.id, (i) => ({ ...i, entries: i.entries.map(complete) }))
            : s.incidents,
        }))
        if (ids.size === 0) return
        sync(async () => {
          const userId = getUserId()
          for (const entryId of ids) {
            if (target.kind === 'project') {
              const project = get().projects.find((p) => p.id === target.id)
              if (project) await dbSyncEntry(project, entryId, userId)
            } else {
              const incident = get().incidents.find((i) => i.id === target.id)
              if (incident) await dbSyncIncidentEntry(incident, entryId, userId)
            }
          }
        }, () => set({ projects: prevProjects, incidents: prevIncidents }))
      },

      deleteStandaloneTask(entryId) {
        const prev = get().standaloneTasks
        set({ standaloneTasks: refreshStandaloneCriticalPath(prev.filter((e) => e.id !== entryId)) })
        sync(async () => {
          const { error } = await supabase.from('entries').delete().eq('id', entryId)
          if (error) throw new Error(error.message)
        }, () => set({ standaloneTasks: prev }))
      },

      async loadCancelledTasks() {
        try {
          const { data: rows, error } = await supabase
            .from('entries')
            .select('*')
            .not('cancelled_at', 'is', null)
            .order('cancelled_at', { ascending: false })
          // Sem a migração das canceladas (coluna ainda não existe) não há o que listar: segue sem barulho.
          if (error) { console.warn('Tarefas canceladas indisponíveis:', error.message); set({ cancelledTasks: [], cancelledTasksLoaded: true }); return }
          const entryRows = (rows ?? []) as DbEntry[]
          const comments: DbComment[] = []
          const ids = entryRows.map((r) => r.id)
          for (let i = 0; i < ids.length; i += 80) {
            const { data } = await supabase.from('comments').select('*').in('entry_id', ids.slice(i, i + 80))
            comments.push(...((data ?? []) as DbComment[]))
          }
          const cancelledTasks: CancelledTask[] = entryRows.map((row) => ({
            entry: dbEntryToStorePartial(row, comments),
            projectId: row.project_id ?? undefined,
            phaseId: row.phase_id ?? undefined,
            incidentId: row.incident_id ?? undefined,
          }))
          set({ cancelledTasks, cancelledTasksLoaded: true })
        } catch (err) {
          console.warn('Tarefas canceladas indisponíveis:', err)
          set({ cancelledTasksLoaded: true })
        }
      },

      cancelTasks(entryIds, reason, note) {
        const state = get()
        const userId = getUserId()
        const nowTs = new Date().toISOString()
        const cleanNote = note?.trim() || undefined
        const wanted = new Set(entryIds)
        const found: CancelledTask[] = []
        const stamp = (e: Entry): Entry => ({
          ...e,
          cancellation: { at: nowTs, byId: userId, reason, note: cleanNote, fromStatus: e.status },
        })

        const prev = { projects: state.projects, incidents: state.incidents, standaloneTasks: state.standaloneTasks, cancelledTasks: state.cancelledTasks }
        const projects = state.projects.map((p) => {
          if (!p.phases.some((ph) => ph.entries.some((e) => wanted.has(e.id)))) return p
          return refreshCriticalPath({
            ...p,
            phases: p.phases.map((ph) => {
              const gone = ph.entries.filter((e) => wanted.has(e.id))
              if (gone.length === 0) return ph
              for (const e of gone) found.push({ entry: stamp(e), projectId: p.id, phaseId: ph.id })
              return { ...ph, entries: ph.entries.filter((e) => !wanted.has(e.id)) }
            }),
          })
        })
        const incidents = state.incidents.map((i) => {
          const gone = i.entries.filter((e) => wanted.has(e.id))
          if (gone.length === 0) return i
          for (const e of gone) found.push({ entry: stamp(e), incidentId: i.id })
          return refreshIncidentCriticalPath({ ...i, entries: i.entries.filter((e) => !wanted.has(e.id)) })
        })
        const goneStandalone = state.standaloneTasks.filter((e) => wanted.has(e.id))
        for (const e of goneStandalone) found.push({ entry: stamp(e) })
        const standaloneTasks = goneStandalone.length > 0
          ? refreshStandaloneCriticalPath(state.standaloneTasks.filter((e) => !wanted.has(e.id)))
          : state.standaloneTasks

        if (found.length === 0) return 0
        set({ projects, incidents, standaloneTasks, cancelledTasks: [...found, ...state.cancelledTasks] })

        sync(async () => {
          const results = await Promise.all(found.map((c) => supabase.from('entries').update({
            cancelled_at: nowTs,
            cancelled_by: userId,
            cancel_reason: reason,
            cancel_note: cleanNote ?? null,
            cancelled_from_status: c.entry.status,
            updated_at: nowTs,
          }).eq('id', c.entry.id)))
          const failed = results.find((r) => r.error)
          if (failed?.error) throw new Error(failed.error.message)
        }, () => set(prev))
        return found.length
      },

      restoreTasks(entryIds, target) {
        const state = get()
        const nowTs = new Date().toISOString()
        const wanted = new Set(entryIds)
        const items = state.cancelledTasks.filter((c) => wanted.has(c.entry.id))
        if (items.length === 0) return

        const prev = { projects: state.projects, incidents: state.incidents, standaloneTasks: state.standaloneTasks, cancelledTasks: state.cancelledTasks }
        // A tarefa volta como estava: só muda a etapa se for escolhida outra (aí vale como escolha manual, com as datas reais da transição).
        const revive = (c: CancelledTask): { entry: Entry; dbPatch: Record<string, unknown> } => {
          const from = c.entry.cancellation?.fromStatus ?? c.entry.status
          const wantStatus = target === 'original' ? from : target
          const base: Entry = { ...c.entry, status: from, cancellation: undefined, lastActivityAt: nowTs }
          const dbPatch: Record<string, unknown> = {
            cancelled_at: null, cancelled_by: null, cancel_reason: null, cancel_note: null, cancelled_from_status: null,
            updated_at: nowTs, last_activity_at: nowTs,
          }
          if (wantStatus === from) return { entry: base, dbPatch }
          const patch: Partial<Entry> = { status: wantStatus, statusOverride: true }
          const dates = applyStatusTransitionDates(base, patch)
          const entry = { ...base, ...patch, ...dates }
          Object.assign(dbPatch, {
            status: entry.status,
            status_override: true,
            actual_start: entry.actualStart ?? null,
            actual_end: entry.actualEnd ?? null,
          })
          return { entry, dbPatch }
        }
        const revived = items.map((c) => ({ c, ...revive(c) }))

        const projects = state.projects.map((p) => {
          const mine = revived.filter((r) => r.c.projectId === p.id && r.c.phaseId && p.phases.some((ph) => ph.id === r.c.phaseId))
          if (mine.length === 0) return p
          return refreshCriticalPath({
            ...p,
            phases: p.phases.map((ph) => {
              const add = mine.filter((r) => r.c.phaseId === ph.id).map((r) => r.entry)
              return add.length === 0 ? ph : { ...ph, entries: [...ph.entries, ...add].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) }
            }),
          })
        })
        const incidents = state.incidents.map((i) => {
          const add = revived.filter((r) => r.c.incidentId === i.id).map((r) => r.entry)
          return add.length === 0 ? i : refreshIncidentCriticalPath({ ...i, entries: [...i.entries, ...add].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) })
        })
        const addStandalone = revived.filter((r) => !r.c.projectId && !r.c.incidentId).map((r) => r.entry)
        const standaloneTasks = addStandalone.length > 0 ? refreshStandaloneCriticalPath([...addStandalone, ...state.standaloneTasks]) : state.standaloneTasks

        set({ projects, incidents, standaloneTasks, cancelledTasks: state.cancelledTasks.filter((c) => !wanted.has(c.entry.id)) })

        sync(async () => {
          const results = await Promise.all(revived.map((r) => supabase.from('entries').update(r.dbPatch).eq('id', r.entry.id)))
          const failed = results.find((r) => r.error)
          if (failed?.error) throw new Error(failed.error.message)
        }, () => set(prev))
      },

      updateStandaloneTaskStatus(entryId, status) {
        const nowTs = new Date().toISOString()
        const prev = get().standaloneTasks
        set({
          standaloneTasks: prev.map((e) => {
            if (e.id !== entryId) return e
            const patch: Partial<Entry> = { status, statusOverride: true, lastActivityAt: nowTs }
            return { ...e, ...patch, ...applyStatusTransitionDates(e, patch) }
          }),
        })
        sync(async () => {
          await dbSyncStandaloneEntry(get().standaloneTasks, entryId, getUserId())
        }, () => set({ standaloneTasks: prev }))
      },

      changeStandaloneTaskDate(entryId, field, value) {
        const { settings } = get()
        const prev = get().standaloneTasks

        const newPhases = applyIsCritical(
          applyDateChange({ phases: [{ id: '_standalone', name: '', order: 0, entries: prev }] }, entryId, field, value, settings.holidays),
        )
        const today = new Date().toISOString().split('T')[0]
        const nowTs = new Date().toISOString()
        const updatedEntries = (newPhases[0]?.entries ?? []).map((e) => {
          const withStatus = applyAutoStatus(e, today)
          return withStatus.id === entryId ? { ...withStatus, lastActivityAt: nowTs } : withStatus
        })

        set({ standaloneTasks: updatedEntries })
        sync(async () => {
          const userId = getUserId()
          const rows = get().standaloneTasks.map((e) => storeEntryToDb(e, null, null, userId))
          if (!rows.length) return
          const { error } = await supabase.from('entries').upsert(rows)
          if (error) throw new Error(error.message)
        }, () => set({ standaloneTasks: prev }))
      },
    }),
    {
      name: 'open-store',
      // Only persist local preferences — global settings are loaded from Supabase
      partialize: (state) => ({
        settings: {
          templates: state.settings.templates,
          templatesVersion: state.settings.templatesVersion,
          incidentTemplates: state.settings.incidentTemplates,
          sidebarCollapsed: state.settings.sidebarCollapsed,
        },
      }),
      merge: (persisted, current) => {
        const persistedObj = persisted as { settings?: Partial<AppSettings> }
        const persistedSettings = persistedObj.settings ?? {}
        const shouldResetTemplates = (persistedSettings.templatesVersion ?? 0) < TEMPLATES_VERSION
        return {
          ...current,
          settings: {
            ...current.settings,
            sidebarCollapsed: persistedSettings.sidebarCollapsed,
            templatesVersion: TEMPLATES_VERSION,
            templates: shouldResetTemplates || !persistedSettings.templates
              ? DEFAULT_TEMPLATES
              : [...persistedSettings.templates, ...DEFAULT_TEMPLATES.filter((d) => !persistedSettings.templates!.some((p) => p.type === d.type))],
            incidentTemplates: persistedSettings.incidentTemplates ?? [],
          },
        } as AppStore
      },
    },
  ),
)
