import { addDays, differenceInCalendarDays, format, getDay, parseISO } from 'date-fns'
import type { Workdays } from '@/types'

const shift = (iso: string, days: number) => format(addDays(parseISO(iso), days), 'yyyy-MM-dd')

export interface CltCalendar {
  holidays: string[]
  workdays: Workdays
  /** Ausências já aprovadas da pessoa: também emendam. */
  absences: { startDate: string; endDate: string; periods: string[] }[]
  /** Emendar feriados: o dia útil sozinho entre um feriado e o fim de semana (ou outro feriado) também é folga. */
  bridges?: boolean
}

export interface CltSimulation {
  start: string
  end: string
  /** Dias corridos, contando fim de semana e feriado: é o que sai do saldo. */
  charged: number
  /** Primeiro e último dia sem trabalhar, contando o que emenda antes e depois. */
  offFrom: string
  offTo: string
  offDays: number
  lastWorkday: string
  returnDay: string
  /** Feriados dentro do período, que saem do saldo mesmo assim. */
  holidaysInside: string[]
  /** Feriados que emendam antes ou depois, sem sair do saldo. */
  holidaysAround: string[]
  /** Emendas dentro do descanso (só com `bridges`). */
  bridgeDays: string[]
  /** A CLT (art. 134, § 3º) não permite começar nos 2 dias antes de feriado ou do descanso semanal. */
  startNotAllowed: boolean
}

const dayOff = (d: string, cal: CltCalendar) => {
  const w = getDay(parseISO(d))
  return w === 0 || (w === 6 && cal.workdays !== 'mon-sat') || cal.holidays.includes(d)
}

export function isBridgeDay(d: string, cal: CltCalendar): boolean {
  const [before, after] = [shift(d, -1), shift(d, 1)]
  return !dayOff(d, cal) && dayOff(before, cal) && dayOff(after, cal) && (cal.holidays.includes(before) || cal.holidays.includes(after))
}

export function simulateClt(start: string, end: string, cal: CltCalendar): CltSimulation {
  const fullAbsence = (d: string) => cal.absences.some((a) => a.startDate <= d && a.endDate >= d && a.periods.includes('morning') && a.periods.includes('afternoon'))
  const off = (d: string) => dayOff(d, cal) || fullAbsence(d) || (!!cal.bridges && isBridgeDay(d, cal))
  const rest = (d: string) => getDay(parseISO(d)) === 0 || cal.holidays.includes(d)
  let offFrom = start
  let offTo = end
  for (let i = 0; i < 120 && off(shift(offFrom, -1)); i++) offFrom = shift(offFrom, -1)
  for (let i = 0; i < 120 && off(shift(offTo, 1)); i++) offTo = shift(offTo, 1)
  const bridgeDays: string[] = []
  if (cal.bridges) for (let d = offFrom; d <= offTo; d = shift(d, 1)) if (isBridgeDay(d, cal)) bridgeDays.push(d)
  return {
    start, end, offFrom, offTo, bridgeDays,
    charged: differenceInCalendarDays(parseISO(end), parseISO(start)) + 1,
    offDays: differenceInCalendarDays(parseISO(offTo), parseISO(offFrom)) + 1,
    lastWorkday: shift(offFrom, -1),
    returnDay: shift(offTo, 1),
    holidaysInside: cal.holidays.filter((h) => h >= start && h <= end),
    holidaysAround: cal.holidays.filter((h) => (h >= offFrom && h < start) || (h > end && h <= offTo)),
    startNotAllowed: [0, 1, 2].some((n) => rest(shift(start, n))),
  }
}

/** Mesma quantidade de dias, até 10 dias antes ou depois, com mais descanso seguido. Só datas em que a CLT permite começar. */
export function betterStart(sim: CltSimulation, today: string, cal: CltCalendar): CltSimulation | null {
  let best: CltSimulation | null = null
  for (let n = 1; n <= 10; n++) {
    for (const s of [-n, n]) {
      const start = shift(sim.start, s)
      const end = shift(sim.end, s)
      if (start <= today || cal.absences.some((a) => a.startDate <= end && a.endDate >= start)) continue
      const other = simulateClt(start, end, cal)
      if (!other.startNotAllowed && other.offDays > (best ?? sim).offDays) best = other
    }
  }
  return best
}

/** Com emenda na ponta das férias, o mesmo descanso com menos dias descontados. */
export function shorterWithBridges(sim: CltSimulation, cal: CltCalendar): CltSimulation | null {
  const trim = (from: string, step: 1 | -1) => {
    let d = from
    let usesBridge = false
    while (d >= sim.start && d <= sim.end && (dayOff(d, cal) || sim.bridgeDays.includes(d))) { usesBridge ||= sim.bridgeDays.includes(d); d = shift(d, step) }
    return usesBridge ? d : from
  }
  const start = trim(sim.start, 1)
  const end = trim(sim.end, -1)
  if ((start === sim.start && end === sim.end) || end < start) return null
  const shorter = simulateClt(start, end, cal)
  return shorter.charged >= 5 && !shorter.startNotAllowed && shorter.offDays >= sim.offDays ? shorter : null
}
