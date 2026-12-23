import { eachDayOfInterval, format, getDay, parseISO } from 'date-fns'
import type { Workdays } from '@/types'
import type { TimeOffPeriod } from '@/types/timeOff'

interface Span { userId: string; startDate: string; endDate: string; periods: TimeOffPeriod[] }
interface Member { id: string; active: boolean; leader_id?: string | null }

export interface Overlap {
  userId: string
  /** Quando a outra pessoa estará fora (a ausência inteira, não só o trecho em comum). */
  from: string
  to: string
  /** Dias corridos em comum; meio período conta 0,5. */
  days: number
  workdays: number
  /** Ainda não aprovado (só quem aprova enxerga). */
  pending: boolean
}

/** Mesmo time: divide algum squad com a pessoa ou responde ao mesmo líder. */
export function teammatesOf(userId: string, people: Member[], squads: { squad_id: string; user_id: string }[]): string[] {
  const leader = people.find((p) => p.id === userId)?.leader_id
  const own = new Set(squads.filter((m) => m.user_id === userId).map((m) => m.squad_id))
  const inSquad = new Set(squads.filter((m) => own.has(m.squad_id)).map((m) => m.user_id))
  return people.filter((p) => p.active && p.id !== userId && (inSquad.has(p.id) || (!!leader && p.leader_id === leader))).map((p) => p.id)
}

const halves = (s: { periods: TimeOffPeriod[] }) => (['morning', 'afternoon'] as const).filter((p) => s.periods.length === 0 || s.periods.includes(p))

/** Ausências do time que coincidem com o período, da que mais coincide para a que menos coincide. */
export function findOverlaps(span: Omit<Span, 'userId'>, team: string[], absences: (Span & { pending?: boolean })[], holidays: string[], workdays: Workdays): Overlap[] {
  const mine = halves(span)
  return absences.filter((a) => team.includes(a.userId) && a.startDate <= span.endDate && a.endDate >= span.startDate)
    .map((a) => {
      const share = halves(a).filter((p) => mine.includes(p)).length / 2
      const common = eachDayOfInterval({
        start: parseISO(a.startDate > span.startDate ? a.startDate : span.startDate),
        end: parseISO(a.endDate < span.endDate ? a.endDate : span.endDate),
      })
      const work = common.filter((d) => getDay(d) !== 0 && (getDay(d) !== 6 || workdays === 'mon-sat') && !holidays.includes(format(d, 'yyyy-MM-dd')))
      return { userId: a.userId, from: a.startDate, to: a.endDate, days: common.length * share, workdays: work.length * share, pending: !!a.pending }
    })
    .filter((o) => o.days > 0)
    .sort((x, y) => Number(x.pending) - Number(y.pending) || y.days - x.days || x.from.localeCompare(y.from))
}
