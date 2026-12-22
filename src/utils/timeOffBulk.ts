import { getDay, isValid, parse, format, parseISO } from 'date-fns'
import type { DateFormat, Workdays } from '@/types'
import type { TimeOffDayKind, TimeOffPeriod, TimeOffRules } from '@/types/timeOff'

// Lançamento em tabela: leitura do que é digitado ou colado do Excel. Regras puras, sem rede nem tela.

export interface BulkRow {
  key: string
  userId: string
  /** Nome colado que não bateu com ninguém. */
  unknownName?: string
  date: string
  /** Dias (ajuste) ou os períodos trabalhados (trabalho extra). */
  mode: 'days' | 'extra'
  days: string
  periods: TimeOffPeriod[]
  reason: string
  /** Recusa do banco na última tentativa. */
  error?: string
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()

/** Células copiadas do Excel ou do Google Planilhas (tabulação e quebras de linha; aspas quando a célula tem quebra). */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [[]]
  let cell = ''; let quoted = false
  const src = text.replace(/\r\n?/g, '\n')
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch !== '"') cell += ch
      else if (src[i + 1] === '"') { cell += '"'; i++ } else quoted = false
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === '\t' || ch === '\n') {
      rows[rows.length - 1].push(cell.trim()); cell = ''
      if (ch === '\n') rows.push([])
    } else cell += ch
  }
  rows[rows.length - 1].push(cell.trim())
  return rows.filter((r) => r.some(Boolean))
}

/** "1,5", "+2", "-0,5 dia" */
export function parseDays(text: string): number | null {
  const m = fold(text).replace('−', '-').match(/^([+-]?)\s*(\d+(?:[.,]\d+)?)\s*(?:dias?|d)?$/)
  if (!m) return null
  return (m[1] === '-' ? -1 : 1) * Number(m[2].replace(',', '.'))
}

export function parsePeriods(text: string): TimeOffPeriod[] | null {
  const t = fold(text)
  if (t === 'dia inteiro' || t === 'dia' || t === 'integral') return ['morning', 'afternoon']
  const parts = t.split(/\s*(?:,|\+|\/| e )\s*/).filter(Boolean)
  const map: Record<string, TimeOffPeriod> = { manha: 'morning', tarde: 'afternoon', noite: 'night' }
  if (parts.length === 0 || parts.some((p) => !map[p])) return null
  return (['morning', 'afternoon', 'night'] as TimeOffPeriod[]).filter((p) => parts.some((x) => map[x] === p))
}

export function parseDay(text: string, dateFormat: DateFormat): string {
  const t = text.trim()
  const dm = dateFormat === 'MM/DD/YYYY' ? ['M/d/yy', 'M/d/yyyy'] : ['d/M/yy', 'd/M/yyyy']
  const f = /^\d{4}-\d{2}-\d{2}$/.test(t) ? 'yyyy-MM-dd' : /\/\d{4}$/.test(t) ? dm[1] : dm[0]
  const d = parse(t, f, new Date())
  return isValid(d) ? format(d, 'yyyy-MM-dd') : ''
}

export interface BulkPerson { id: string; name: string; email?: string }

/** Pelo e-mail, pelo nome inteiro ou pelo começo do nome, desde que só uma pessoa sirva. */
export function matchPerson(text: string, people: BulkPerson[]): string {
  const t = fold(text)
  if (!t) return ''
  const exact = people.filter((p) => fold(p.name) === t || (p.email && fold(p.email) === t))
  if (exact.length > 0) return exact.length === 1 ? exact[0].id : ''
  const starts = people.filter((p) => fold(p.name).startsWith(`${t} `))
  return starts.length === 1 ? starts[0].id : ''
}

export function newRow(patch: Partial<BulkRow> = {}): BulkRow {
  return { key: crypto.randomUUID(), userId: '', date: '', mode: 'days', days: '', periods: [], reason: '', ...patch }
}

/** Colunas: Pessoa, Data, Dias ou período, Motivo. O cabeçalho, se vier, é ignorado. */
export function rowsFromPaste(text: string, people: BulkPerson[], dateFormat: DateFormat): BulkRow[] {
  const cells = parseTsv(text)
  if (cells.length && ['pessoa', 'nome', 'colaborador'].includes(fold(cells[0][0] ?? ''))) cells.shift()
  return cells.map(([who = '', when = '', amount = '', ...rest]) => {
    const userId = matchPerson(who, people)
    const periods = parsePeriods(amount)
    const n = parseDays(amount)
    return newRow({
      userId, unknownName: who && !userId ? who : undefined, date: parseDay(when, dateFormat),
      ...(periods ? { mode: 'extra' as const, periods } : { days: n === null ? amount : String(n).replace('.', ',') }),
      reason: rest.filter(Boolean).join(' ').replace(/\s+/g, ' '),
    })
  })
}

export function dayKind(iso: string, holidays: string[], workdays: Workdays): TimeOffDayKind {
  const w = getDay(parseISO(iso))
  return holidays.includes(iso) ? 'holiday' : w === 0 ? 'sunday' : w === 6 && workdays !== 'mon-sat' ? 'saturday' : 'weekday'
}

/** Crédito do trabalho extra pela regra atual. Só para mostrar: quem calcula de verdade é o banco. */
export function extraCredit(kind: TimeOffDayKind, periods: number, rules: TimeOffRules): number {
  const mult = { holiday: rules.holidayMult, sunday: rules.sundayMult, saturday: rules.saturdayMult, weekday: rules.weekdayMult }[kind]
  return periods * 0.5 * mult
}

/** O que falta para a linha poder ser lançada, ou null. Linha sem valor é ignorada (ver isBlank). */
export function rowProblem(r: BulkRow, holidays: string[], workdays: Workdays): string | null {
  if (!r.userId) return r.unknownName ? `Não achei "${r.unknownName}"` : 'Escolha a pessoa'
  if (!r.date) return 'Informe a data'
  if (r.mode === 'days') {
    const n = parseDays(r.days)
    if (n === null) return 'Dias inválidos'
    if (Math.abs(n) > 365) return 'Valor fora do limite'
  } else if (dayKind(r.date, holidays, workdays) === 'weekday' && (r.periods.length !== 1 || r.periods[0] !== 'night')) {
    return 'Em dia útil, só a noite conta'
  }
  return r.reason.trim() || r.mode === 'days' ? null : 'Informe o motivo'
}

/** Sem valor preenchido: não entra no lançamento. Uma linha colada com algo não lido continua valendo, para ser corrigida. */
export function isBlank(r: BulkRow): boolean {
  if (r.mode === 'extra') return r.periods.length === 0
  return r.days.trim() === '' ? !r.unknownName : parseDays(r.days) === 0
}
