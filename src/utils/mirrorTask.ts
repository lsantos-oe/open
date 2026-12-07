import { parseISO } from 'date-fns'
import { parseHolidays, workdaysBetween } from '@/utils/businessDays'
import type { Entry, EntryOwner, Workdays } from '@/types'

// Tarefa-espelho: ao abrir um incidente, uma tarefa já nasce dentro dele representando a resolução — com o mesmo
// prazo, o mesmo responsável (executor) e a mesma descrição. O cliente e os projetos são os do próprio incidente
// (a tarefa mora nele). A API tem a mesma regra em supabase/functions/api/services/incidents.ts: mexeu aqui, mexa lá.

export const MIRROR_TASK_PREFIX = 'Resolver incidente: '

export function mirrorTaskName(incidentTitle: string): string {
  return `${MIRROR_TASK_PREFIX}${incidentTitle.trim()}`.slice(0, 300)
}

interface IncidentLike {
  title: string
  description?: string
  owner?: EntryOwner
  deadline?: string
}

interface Options {
  id: string
  /** Hoje (YYYY-MM-DD, relógio de quem criou). */
  today: string
  holidays: string[]
  workdays?: Workdays
  /** Executor quando o incidente não tem responsável (ex.: criado pelo assistente de IA): quem está criando. */
  fallbackOwner?: EntryOwner
  nowIso: string
}

/** Monta a tarefa-espelho de um incidente. Com prazo: começa hoje (ou no prazo, se ele já passou) e termina no prazo. */
export function buildMirrorTask(incident: IncidentLike, o: Options): Entry {
  const owner = incident.owner ?? o.fallbackOwner
  const executor: EntryOwner | undefined = owner ? { ...owner, id: owner.id, kind: 'executor' } : undefined
  const end = incident.deadline || undefined
  const start = end ? (o.today < end ? o.today : end) : undefined
  const durationDays = start && end ? workdaysBetween(parseISO(start), parseISO(end), parseHolidays(o.holidays), o.workdays) + 1 : undefined
  return {
    id: o.id,
    type: 'task',
    name: mirrorTaskName(incident.title),
    description: incident.description || undefined,
    responsible: executor?.name ?? '',
    responsibleMemberId: executor?.type === 'member' ? executor.memberId : undefined,
    owners: executor ? [executor] : [],
    dependsOn: [],
    isCritical: false,
    plannedStart: start,
    plannedEnd: end,
    durationDays,
    riskFlag: 'none',
    status: 'pending', // etapa automática: vira "Em andamento" sozinha a partir da data de início
    subtasks: [],
    comments: [],
    links: [],
    order: 0,
    lastActivityAt: o.nowIso,
  }
}
