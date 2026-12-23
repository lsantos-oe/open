import { addDays, addYears, differenceInCalendarDays, format, getDay, parseISO } from 'date-fns'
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
export function betterStart(sim: CltSimulation, today: string, cal: CltCalendar, expiresOn?: string): CltSimulation | null {
  let best: CltSimulation | null = null
  for (let n = 1; n <= 10; n++) {
    for (const s of [-n, n]) {
      const start = shift(sim.start, s)
      const end = shift(sim.end, s)
      // não troca um aviso por outro: respeita os 30 dias de antecedência e o vencimento se o período já respeitava
      if (start < shift(today, 30) && sim.start >= shift(today, 30)) continue
      if (expiresOn && end > expiresOn && sim.end <= expiresOn) continue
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
  if (sim.charged >= 14 && shorter.charged < 14) return null // perderia o período de 14 dias
  return shorter.charged >= 5 && !shorter.startNotAllowed && shorter.offDays >= sim.offDays ? shorter : null
}

export interface CltRulesInput {
  today: string
  /** Saldo e vencimento lidos do Ploomes. Sem valor: não dá para conferir as regras do ciclo. */
  balance?: { balance: number; expiresOn?: string; period14?: boolean }
  /** Outras férias CLT da pessoa, tiradas ou marcadas. */
  others: { startDate: string; endDate: string }[]
  day: (iso: string) => string
}

const days = (n: number) => `${n.toLocaleString('pt-BR')} ${Math.abs(n) <= 1 ? 'dia' : 'dias'}`
const lengthOf = (a: { startDate: string; endDate: string }) => differenceInCalendarDays(parseISO(a.endDate), parseISO(a.startDate)) + 1

/** Regras da CLT que o período simulado não cumpre ou põe em risco (arts. 134, 135 e 137). Só avisa. */
export function cltWarnings(sim: CltSimulation, { today, balance, others, day }: CltRulesInput): string[] {
  const out: string[] = []
  const left = balance ? balance.balance - sim.charged : null
  const expires = balance?.expiresOn
  const notice = differenceInCalendarDays(parseISO(sim.start), parseISO(today))

  if (notice < 0) out.push('A data de início já passou.')
  else if (notice < 30) out.push(`${notice === 0 ? 'O início é hoje' : notice === 1 ? 'Falta 1 dia para o início' : `Faltam ${notice} dias para o início`}. A empresa precisa comunicar as férias com pelo menos 30 dias de antecedência: confirme com o DP.`)
  if (sim.startNotAllowed) out.push('As férias não podem começar nos 2 dias antes de feriado ou do descanso semanal, nem no próprio dia.')
  if (sim.charged < 5) out.push('Cada período de férias precisa ter pelo menos 5 dias corridos.')
  if (left !== null && left < 0) out.push(`Faltam ${days(-left)} de saldo para esse período.`)
  if (expires && sim.end > expires) {
    const late = differenceInCalendarDays(parseISO(sim.end), parseISO(sim.start > expires ? shift(sim.start, -1) : expires))
    out.push(`O saldo vence em ${day(expires)}, e ${sim.start > expires ? 'o período inteiro fica' : `${days(late)} ${late === 1 ? 'fica' : 'ficam'}`} depois disso. Férias dadas fora do prazo da CLT são pagas em dobro: antecipe as datas ou confirme o prazo com o DP.`)
  }
  // depois do vencimento, o saldo e os períodos seriam de outro ciclo
  if (left === null || left < 0 || (expires && sim.start > expires)) return out

  const from = expires && format(addYears(parseISO(expires), -1), 'yyyy-MM-dd')
  const cycle = expires && from ? others.filter((a) => a.startDate > from && a.startDate <= expires && !(a.startDate <= sim.end && a.endDate >= sim.start)) : []
  const has14 = sim.charged >= 14 || balance?.period14 || cycle.some((a) => lengthOf(a) >= 14)
  if (!has14 && left < 14) {
    out.push(`Um dos períodos do ciclo precisa ter pelo menos 14 dias corridos. Este tem ${days(sim.charged)} e ${left <= 1 ? 'sobra' : 'sobram'} ${days(left)}, então não cabe mais um de 14${balance?.period14 === false ? '' : '. Se a pessoa já tirou esse período, desconsidere'}.`)
  }
  if (left > 0 && left < 5) out.push(`${left <= 1 ? 'Sobra' : 'Sobram'} ${days(left)}, menos que o mínimo de 5 para outro período. Inclua nestas férias ou veja com o DP o que fazer com ${left <= 1 ? 'ele' : 'eles'}.`)
  if (cycle.length >= 3) out.push(`As férias do ciclo podem ser divididas em até 3 períodos, e já há ${cycle.length} no Open.`)
  else if (cycle.length === 2 && left > 0) out.push(`Este seria o 3º e último período do ciclo, e ainda ${left <= 1 ? 'sobraria' : 'sobrariam'} ${days(left)}.`)
  return out
}
