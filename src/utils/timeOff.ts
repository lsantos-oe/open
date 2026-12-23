import { differenceInCalendarDays, parseISO } from 'date-fns'
import type { Entry, Incident, Phase, Project, ProjectCycle, Workdays } from '@/types'
import type { TimeOffAbsence, TimeOffClt, TimeOffDayKind, TimeOffKind, TimeOffPeriod, TimeOffRequest, TimeOffStatus } from '@/types/timeOff'
import type { BadgeVariant } from '@/components/ui/Badge'
import { addWorkdays, parseHolidays, toISODate, workdaysBetween } from '@/utils/businessDays'
import { applyDateChange, buildEntryMap } from '@/utils/dateEngine'
import { entryOwnersOf, ownerResolver } from '@/utils/involvement'

// Regras puras da área Férias e folgas. Valores e saldos são calculados no banco (time_off_*): aqui ficam os textos e a
// parte das tarefas que caem numa ausência.

export const KIND_LABEL: Record<TimeOffKind, string> = {
  extra: 'Trabalho extra',
  day_off: 'Folga com créditos',
  credit_vacation: 'Férias com créditos',
  clt_vacation: 'Férias CLT',
  adjustment: 'Ajuste',
}
export const PERIOD_LABEL: Record<TimeOffPeriod, string> = { morning: 'manhã', afternoon: 'tarde', night: 'noite' }
export const DAY_LABEL: Record<TimeOffDayKind, string> = { holiday: 'feriado', sunday: 'domingo', saturday: 'sábado', weekday: 'dia útil' }
export const STATUS_STYLE: Record<TimeOffStatus, { label: string; variant: BadgeVariant }> = {
  pending: { label: 'Em análise', variant: 'yellow' },
  approved: { label: 'Aprovado', variant: 'green' },
  rejected: { label: 'Recusado', variant: 'red' },
  cancelled: { label: 'Cancelado', variant: 'gray' },
}

type Labeled = Pick<TimeOffRequest, 'kind' | 'source'>
/** DayOff do Ploomes é uma folga que não gasta créditos. */
export const kindLabel = (r: Labeled) => (r.source === 'ploomes' && r.kind === 'day_off' ? 'DayOff' : KIND_LABEL[r.kind])
/** Férias CLT e o que vem do Ploomes não mexem nos créditos. */
export const usesCredits = (r: Labeled) => r.kind !== 'clt_vacation' && r.source !== 'ploomes'

export const isAbsenceKind = (k: TimeOffKind) => k === 'day_off' || k === 'credit_vacation' || k === 'clt_vacation'

/** Folga com créditos de dia inteiro por mais de 2 dias corridos conta como férias com créditos. O desconto é o mesmo: só dias úteis. */
export function effectiveKind(r: Pick<TimeOffRequest, 'kind' | 'source' | 'startDate' | 'endDate' | 'periods'>): TimeOffKind {
  const fullDay = r.periods.includes('morning') && r.periods.includes('afternoon')
  const long = differenceInCalendarDays(parseISO(r.endDate), parseISO(r.startDate)) >= 2
  return r.kind === 'day_off' && r.source === 'open' && fullDay && long ? 'credit_vacation' : r.kind
}

/** Alteração em análise de um pedido aprovado (o aprovado continua valendo até ela ser decidida). */
export const isPendingEdit = (r: Pick<TimeOffRequest, 'status' | 'replaces'>) => r.status === 'pending' && !!r.replaces

const num = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
/** "1,5 dia", "2 dias", "-0,5 dia" */
export function fmtDays(n: number): string {
  return `${num(n)} ${Math.abs(n) < 2 ? 'dia' : 'dias'}`
}
/** Com sinal: "+2 dias", "-0,5 dia" */
export const fmtSigned = (n: number) => `${n > 0 ? '+' : ''}${fmtDays(n)}`

/** De qual saldo saem os dias de uma ausência. Férias CLT contam dias corridos; créditos, só os úteis. */
export function absenceSource(r: Pick<TimeOffRequest, 'kind' | 'source' | 'startDate' | 'endDate' | 'amount'>): string {
  if (r.kind === 'clt_vacation') return `${fmtDays(differenceInCalendarDays(parseISO(r.endDate), parseISO(r.startDate)) + 1)} das férias CLT`
  return usesCredits(r) ? `${fmtDays(Math.abs(r.amount))} dos créditos` : 'DayOff, não desconta saldo'
}

export function periodsText(periods: TimeOffPeriod[]): string {
  if (periods.length === 0) return ''
  if (periods.length === 2 && periods.includes('morning') && periods.includes('afternoon')) return 'dia inteiro'
  const names = periods.map((p) => PERIOD_LABEL[p])
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`
}

export type FormatDay = (iso: string) => string

/** "10 dias", "Não vendeu". Vazio = ainda não lido do Ploomes. */
export const soldText = (c: TimeOffClt) => (c.soldDays === undefined ? '' : c.soldDays > 0 ? fmtDays(c.soldDays) : 'Não vendeu')
/** Período de 14 dias no ciclo atual: "Já tirou", "Em andamento", "Marcado" ou "Ainda não". */
export const period14Text = (c: TimeOffClt, today: string) => (c.period14 === undefined ? '' : !c.period14 ? 'Ainda não'
  : c.period14Start && c.period14Start > today ? 'Marcado' : c.period14End && c.period14End >= today ? 'Em andamento' : 'Já tirou')
export const period14Dates = (c: TimeOffClt, day: FormatDay) => (c.period14Start && c.period14End ? `${day(c.period14Start)} a ${day(c.period14End)}` : '')

export function requestWhen(r: Pick<TimeOffRequest, 'kind' | 'startDate' | 'endDate' | 'periods'>, day: FormatDay): string {
  const range = r.startDate === r.endDate ? day(r.startDate) : `${day(r.startDate)} a ${day(r.endDate)}`
  const p = r.kind === 'extra' || r.kind === 'day_off' ? periodsText(r.periods) : ''
  return p ? `${range}, ${p}` : range
}

// ─── Tarefas durante a ausência ─────────────────────────────────────────────

export type ConflictScope = { kind: 'project' | 'incident'; id: string; name: string } | { kind: 'standalone' }

export interface AbsenceConflict {
  entry: Entry
  scope: ConflictScope
  /** Prazo (ou data do marco/reunião). */
  due?: string
  /** Começa dentro da ausência: adiar move o início (e o fim junto). Senão, só o fim. */
  startsInside: boolean
  /** As datas vêm das subtarefas: não dá para adiar por aqui. */
  datesFromSubtasks: boolean
}

export interface WorkScope { projects: Project[]; incidents: Incident[]; standaloneTasks: Entry[] }
type Directory = Parameters<typeof ownerResolver>[0]

/** Todas as tarefas com o lugar onde moram (subtarefas inclusive). */
export function allWork(work: WorkScope): { entry: Entry; scope: ConflictScope }[] {
  const out: { entry: Entry; scope: ConflictScope }[] = []
  const add = (entries: Entry[], scope: ConflictScope) => {
    for (const e of entries) { out.push({ entry: e, scope }); for (const s of e.subtasks) out.push({ entry: s, scope }) }
  }
  for (const p of work.projects) if (p.status !== 'done') add(p.phases.flatMap((ph) => ph.entries), { kind: 'project', id: p.id, name: p.name })
  for (const i of work.incidents) if (i.status !== 'resolved' && i.status !== 'closed') add(i.entries, { kind: 'incident', id: i.id, name: i.title })
  add(work.standaloneTasks, { kind: 'standalone' })
  return out
}

/** Quem executa: o responsável marcado como executor; em tarefas antigas, sem marcação, qualquer um dos responsáveis. */
export function executesEntry(entry: Entry, userId: string, resolver: ReturnType<typeof ownerResolver>): boolean {
  return entryOwnersOf(entry).some((o) => o.kind !== 'validator' && resolver.userIdOf(o) === userId)
}

/** Tarefas em aberto da pessoa que vencem ou começam entre as duas datas. */
export function findConflicts(work: WorkScope, directory: Directory, userId: string, start: string, end: string): AbsenceConflict[] {
  const resolver = ownerResolver(directory)
  const inside = (d?: string) => !!d && d >= start && d <= end
  const out: AbsenceConflict[] = []
  for (const { entry, scope } of allWork(work)) {
    if (entry.status === 'done' || entry.actualEnd || !executesEntry(entry, userId, resolver)) continue
    const due = entry.type === 'task' ? entry.plannedEnd ?? entry.plannedStart : entry.plannedDate
    const startsInside = entry.type === 'task' && inside(entry.plannedStart)
    if (!inside(due) && !startsInside) continue
    out.push({ entry, scope, due, startsInside, datesFromSubtasks: entry.subtasks.some((s) => s.plannedStart || s.plannedEnd) })
  }
  return out.sort((a, b) => (a.due ?? '').localeCompare(b.due ?? '') || a.entry.name.localeCompare(b.entry.name, 'pt-BR'))
}

/** Primeiro dia útil depois da ausência, pulando outras ausências da mesma pessoa. */
export function returnDate(end: string, userId: string, absences: TimeOffAbsence[], holidays: string[], workdays: Workdays): string {
  const hd = parseHolidays(holidays)
  let day = toISODate(addWorkdays(parseISO(end), 1, hd, workdays))
  for (let guard = 0; guard < 400; guard++) {
    const hit = absences.find((a) => a.userId === userId && a.startDate <= day && a.endDate >= day)
    if (!hit) break
    day = toISODate(addWorkdays(parseISO(hit.endDate), 1, hd, workdays))
  }
  return day
}

export type DateStep = { field: 'plannedStart' | 'plannedEnd' | 'plannedDate'; value: string }

export interface PostponePlan {
  /** Mudanças de data a aplicar, em ordem, pelas ações da store. */
  steps: DateStep[]
  from?: string
  to: string
  /** Tarefas dependentes que mudam de data junto. */
  shifted: { id: string; name: string; from: string; to: string }[]
  /** Por que não dá para adiar (ex.: passaria do fim do ciclo). */
  blocked?: string
}

const endOf = (e: Entry) => (e.type === 'task' ? e.plannedEnd ?? e.plannedStart : e.plannedDate)

/** Simula o adiamento com o mesmo motor de datas do plano, sem gravar nada. */
export function planPostpone(
  phases: Phase[], c: AbsenceConflict, to: string, holidays: string[], cycles: ProjectCycle[], day: FormatDay,
): PostponePlan {
  const e = c.entry
  const steps: DateStep[] = []
  if (e.type !== 'task') {
    steps.push({ field: 'plannedDate', value: to })
  } else if (c.startsInside) {
    const hd = parseHolidays(holidays)
    // Sem duração gravada, o motor não empurraria o fim: ela sai das próprias datas.
    if (e.plannedEnd && !e.durationDays) steps.push({ field: 'plannedEnd', value: e.plannedEnd })
    steps.push({ field: 'plannedStart', value: to })
    if (e.plannedEnd && !e.durationDays) {
      const span = Math.max(0, workdaysBetween(parseISO(e.plannedStart!), parseISO(e.plannedEnd), hd))
      steps.push({ field: 'plannedEnd', value: toISODate(addWorkdays(parseISO(to), span, hd)) })
    }
  } else {
    steps.push({ field: 'plannedEnd', value: to })
  }

  const before = buildEntryMap({ phases })
  let next = phases
  for (const s of steps) next = applyDateChange({ phases: next }, e.id, s.field, s.value, holidays)
  const after = buildEntryMap({ phases: next })

  const shifted: PostponePlan['shifted'] = []
  let blocked: string | undefined
  if (c.datesFromSubtasks) blocked = 'As datas desta tarefa vêm das subtarefas. Adie as subtarefas, passe para outra pessoa ou mantenha.'
  for (const [id, a] of after) {
    const b = before.get(id)
    const from = b && endOf(b); const dest = endOf(a)
    const moved = !!b && (from !== dest || b.plannedStart !== a.plannedStart)
    if (!moved || !dest) continue
    if (id !== e.id) shifted.push({ id, name: a.name, from: from ?? '', to: dest })
    const cycle = a.cycleId ? cycles.find((x) => x.id === a.cycleId) : undefined
    if (!blocked && cycle && dest > cycle.endDate) {
      blocked = `${id === e.id ? 'A tarefa' : `"${a.name}", que depende dela,`} passaria do fim do ciclo ${cycle.number} (${day(cycle.endDate)}). Passe para outra pessoa ou mantenha.`
    }
  }
  const final = after.get(e.id)
  return { steps, from: endOf(e), to: (final && endOf(final)) ?? to, shifted, blocked }
}

/** Fases do lugar onde a tarefa mora (incidente e tarefas soltas viram uma fase única, como na store). */
export function phasesOf(work: WorkScope, scope: ConflictScope): Phase[] {
  if (scope.kind === 'project') return work.projects.find((p) => p.id === scope.id)?.phases ?? []
  const entries = scope.kind === 'incident' ? work.incidents.find((i) => i.id === scope.id)?.entries ?? [] : work.standaloneTasks
  return [{ id: '_flat', name: '', order: 0, entries }]
}

/** Tarefas em aberto de cada pessoa e quantas delas caem entre as datas: ajuda a escolher quem assume. */
export function workloads(work: WorkScope, directory: Directory, start: string, end: string): Map<string, { open: number; inWindow: number }> {
  const resolver = ownerResolver(directory)
  const out = new Map<string, { open: number; inWindow: number }>()
  for (const { entry } of allWork(work)) {
    if (entry.status === 'done' || entry.actualEnd || entry.type !== 'task') continue
    const s = entry.plannedStart ?? entry.plannedEnd; const f = entry.plannedEnd ?? entry.plannedStart
    const ids = new Set(entryOwnersOf(entry).filter((o) => o.kind !== 'validator').map((o) => resolver.userIdOf(o)))
    for (const id of ids) {
      if (!id) continue
      const w = out.get(id) ?? { open: 0, inWindow: 0 }
      w.open++
      if (s && f && s <= end && f >= start) w.inWindow++
      out.set(id, w)
    }
  }
  return out
}
