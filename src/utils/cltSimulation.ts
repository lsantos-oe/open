import { addDays, differenceInCalendarDays, format, getDay, parseISO } from 'date-fns'
import type { Workdays } from '@/types'

const shift = (iso: string, days: number) => format(addDays(parseISO(iso), days), 'yyyy-MM-dd')

export interface CltCalendar {
  holidays: string[]
  workdays: Workdays
  /** Ausências já aprovadas da pessoa: também emendam. */
  absences: { startDate: string; endDate: string; periods: string[] }[]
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
  /** A CLT (art. 134, § 3º) não permite começar nos 2 dias antes de feriado ou do descanso semanal. */
  startNotAllowed: boolean
}

export function simulateClt(start: string, end: string, cal: CltCalendar): CltSimulation {
  const fullAbsence = (d: string) => cal.absences.some((a) => a.startDate <= d && a.endDate >= d && a.periods.includes('morning') && a.periods.includes('afternoon'))
  const off = (d: string) => {
    const w = getDay(parseISO(d))
    return w === 0 || (w === 6 && cal.workdays !== 'mon-sat') || cal.holidays.includes(d) || fullAbsence(d)
  }
  const rest = (d: string) => getDay(parseISO(d)) === 0 || cal.holidays.includes(d)
  let offFrom = start
  let offTo = end
  for (let i = 0; i < 120 && off(shift(offFrom, -1)); i++) offFrom = shift(offFrom, -1)
  for (let i = 0; i < 120 && off(shift(offTo, 1)); i++) offTo = shift(offTo, 1)
  return {
    start, end, offFrom, offTo,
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

export interface BridgeScenario {
  /** Dias de emenda considerados: o dia útil sozinho entre um feriado e o fim de semana (ou outro feriado). */
  days: string[]
  /** As mesmas férias, se a empresa der a emenda. */
  sim: CltSimulation
  /** O mesmo descanso com férias mais curtas, quando a emenda está na ponta do período. */
  shorter?: CltSimulation
}

/** Férias com e sem emenda: um cenário por emenda que cai dentro das férias ou encosta nelas e, se houver mais de uma, outro com todas. */
export function bridgeScenarios(sim: CltSimulation, cal: CltCalendar): BridgeScenario[] {
  const dayOff = (d: string) => {
    const w = getDay(parseISO(d))
    return w === 0 || (w === 6 && cal.workdays !== 'mon-sat') || cal.holidays.includes(d)
  }
  const isBridge = (d: string) => {
    const [before, after] = [shift(d, -1), shift(d, 1)]
    return !dayOff(d) && dayOff(before) && dayOff(after) && (cal.holidays.includes(before) || cal.holidays.includes(after))
  }
  /** A emenda é folga como outra ausência: não muda o que a CLT diz sobre o início. */
  const withDays = (days: string[]): CltCalendar => ({
    ...cal, absences: [...cal.absences, ...days.map((d) => ({ startDate: d, endDate: d, periods: ['morning', 'afternoon'] }))],
  })

  const bridges: string[] = []
  for (let d = sim.start; d <= sim.end; d = shift(d, 1)) if (isBridge(d)) bridges.push(d)
  // Uma emenda na borda pode encostar em outra
  let edge = sim
  for (let i = 0; i < 10; i++) {
    const found = [edge.lastWorkday, edge.returnDay].filter(isBridge)
    if (found.length === 0) break
    bridges.push(...found)
    edge = simulateClt(sim.start, sim.end, withDays(bridges))
  }
  bridges.sort()

  const scenario = (days: string[]): BridgeScenario => {
    const calendar = withDays(days)
    const same = simulateClt(sim.start, sim.end, calendar)
    const free = (d: string) => dayOff(d) || days.includes(d)
    const trim = (from: string, step: 1 | -1) => {
      let d = from
      let usesBridge = false
      while (free(d) && d >= sim.start && d <= sim.end) { usesBridge ||= days.includes(d); d = shift(d, step) }
      return usesBridge ? d : from
    }
    const start = trim(sim.start, 1)
    const end = trim(sim.end, -1)
    const shorter = (start !== sim.start || end !== sim.end) && end >= start ? simulateClt(start, end, calendar) : undefined
    return { days, sim: same, shorter: shorter && shorter.charged >= 5 && !shorter.startNotAllowed && shorter.offDays >= same.offDays ? shorter : undefined }
  }
  const each = bridges.map((d) => scenario([d]))
  return bridges.length > 1 ? [...each, scenario(bridges)] : each
}
