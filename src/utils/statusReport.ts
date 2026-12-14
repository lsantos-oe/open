import { isLate } from './statusCalc'
import i18n from '@/i18n'
import { Project, AppSettings, Entry, Phase, ProjectCharter, OpenPoint, PhaseSide } from '@/types'
import { projectDurationDays, projectDateRange, isProjectDelayed } from './projectStats'
import { computeVariance } from './dateEngine'
import { markdownToSafeHtml, markdownToPlainText } from './docText'
import { localTodayISO } from './closeOut'

// ─── types ────────────────────────────────────────────────────────────────────

/** O que aparece no cabeçalho do report (os dois layouts). */
export interface ReportHeaderWidgets {
  client: boolean
  leader: boolean
  dev: boolean
  status: boolean
  duration: boolean
  variance: boolean
  projectedEnd: boolean
  generatedDate: boolean
}

/** Dados que o report não tem dentro do projeto e que quem chama monta (ex.: o grupo de clientes). */
export interface ReportOpts {
  /** Texto do cabeçalho no lugar do cliente; sem ele usa o nome do primeiro cliente do projeto. */
  clientLabel?: string
}

export type SectionKey =
  | 'comment' | 'summary' | 'phaseStatus' | 'overview' | 'team' | 'charter' | 'milestones'
  | 'openPoints' | 'notes' | 'plan' | 'delayLog' | 'risks'

/** Ordem padrão das seções (as que já existiam mantêm a posição relativa de sempre). */
export const DEFAULT_SECTION_ORDER: SectionKey[] = [
  'comment', 'summary', 'phaseStatus', 'overview', 'team', 'charter', 'milestones', 'openPoints', 'notes', 'plan', 'delayLog', 'risks',
]

/** Bloco de texto livre (ex.: "Fora do escopo"): um título e um texto, com a posição escolhida na ordem. */
export interface ReportTextBlock {
  id: string
  title: string
  text: string
}

export type ReportLang = 'pt' | 'en' | 'es'

export interface ReportConfig {
  layout: 'standard' | 'ploomes'
  header: ReportHeaderWidgets
  /** Idioma dos títulos e rótulos do report; sem ele usa o do projeto. Textos escritos à mão ficam como foram digitados. */
  lang?: ReportLang
  /** Comentário do período: escrito a cada report e nunca vai para um modelo. */
  comment: string
  sections: Record<SectionKey, boolean>
  /** Ordem de exibição: chave de seção ou `block:<id>` de um bloco de texto. */
  order: string[]
  blocks: ReportTextBlock[]
  /** Frentes (fases) que entram nas seções que as listam; null = todas. */
  phaseIds: string[] | null
  openPoints: { includeResolved: boolean; groupBy: 'none' | 'priority'; includeDescription: boolean }
  /** periodDays 0 = todo o histórico. */
  notes: { periodDays: number; includeMeetings: boolean }
  planColumns: {
    type: boolean
    responsible: boolean
    deps: boolean
    plannedStart: boolean
    plannedEnd: boolean
    baselineStart: boolean
    baselineEnd: boolean
    variance: boolean
    duration: boolean
    status: boolean
  }
}

/** Cabeçalho de cada layout como era antes da escolha: o padrão mostra cliente, líder, dev e a data; o Ploomes, tudo. */
export function defaultHeaderWidgets(layout: ReportConfig['layout']): ReportHeaderWidgets {
  const all = layout === 'ploomes'
  return { client: true, leader: true, dev: true, status: all, duration: all, variance: all, projectedEnd: all, generatedDate: true }
}

export const DEFAULT_REPORT_CONFIG: ReportConfig = {
  layout: 'standard',
  header: defaultHeaderWidgets('standard'),
  comment: '',
  sections: {
    comment: true,
    summary: true,
    phaseStatus: true,   // só aparece se alguma frente tiver status preenchido
    overview: false,
    team: false,
    charter: false,
    milestones: true,
    openPoints: false,   // conteúdo da operação: quem publica liga de propósito
    notes: false,
    plan: true,
    delayLog: true,
    risks: true,
  },
  order: [...DEFAULT_SECTION_ORDER],
  blocks: [],
  phaseIds: null,
  openPoints: { includeResolved: false, groupBy: 'none', includeDescription: true },
  notes: { periodDays: 15, includeMeetings: true },
  planColumns: {
    type: true,
    responsible: true,
    deps: false,
    plannedStart: true,
    plannedEnd: true,
    baselineStart: false,
    baselineEnd: false,
    variance: true,
    duration: false,
    status: true,
  },
}

const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback)

/** Qualquer configuração (salva num modelo, no navegador, de uma versão antiga) → ReportConfig completo e válido. */
export function normalizeReportConfig(raw: unknown): ReportConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>
  const d = DEFAULT_REPORT_CONFIG
  const layout: ReportConfig['layout'] = r.layout === 'ploomes' ? 'ploomes' : 'standard'

  const blocks: ReportTextBlock[] = (Array.isArray(r.blocks) ? r.blocks : [])
    .filter((b: any) => b && typeof b.id === 'string' && b.id)
    .map((b: any) => ({ id: b.id, title: String(b.title ?? '').slice(0, 120), text: String(b.text ?? '').slice(0, 20000) }))
  const blockKeys = new Set(blocks.map((b) => `block:${b.id}`))

  // ordem: o que a pessoa salvou (só chaves válidas, sem repetir) + o que faltar na posição padrão + blocos novos no fim
  const known = new Set<string>(DEFAULT_SECTION_ORDER)
  const order: string[] = []
  for (const k of Array.isArray(r.order) ? r.order : []) {
    if (typeof k === 'string' && (known.has(k) || blockKeys.has(k)) && !order.includes(k)) order.push(k)
  }
  DEFAULT_SECTION_ORDER.forEach((key, i) => {
    if (order.includes(key)) return
    let at = 0
    for (let j = i - 1; j >= 0; j--) {
      const idx = order.indexOf(DEFAULT_SECTION_ORDER[j])
      if (idx >= 0) { at = idx + 1; break }
    }
    order.splice(at, 0, key)
  })
  for (const k of blockKeys) if (!order.includes(k)) order.push(k)

  const sections = { ...d.sections }
  for (const k of DEFAULT_SECTION_ORDER) sections[k] = bool(r.sections?.[k], d.sections[k])

  const planColumns = { ...d.planColumns }
  for (const k of Object.keys(planColumns) as (keyof ReportConfig['planColumns'])[]) planColumns[k] = bool(r.planColumns?.[k], d.planColumns[k])

  const headerDefaults = defaultHeaderWidgets(layout)
  const header = { ...headerDefaults }
  for (const k of Object.keys(header) as (keyof ReportHeaderWidgets)[]) header[k] = bool(r.header?.[k], headerDefaults[k])

  const periodDays = Number(r.notes?.periodDays)
  return {
    layout,
    header,
    lang: r.lang === 'pt' || r.lang === 'en' || r.lang === 'es' ? r.lang : undefined,
    comment: typeof r.comment === 'string' ? r.comment.slice(0, 20000) : '',
    sections,
    order,
    blocks,
    phaseIds: Array.isArray(r.phaseIds) ? r.phaseIds.filter((x: unknown): x is string => typeof x === 'string') : null,
    openPoints: {
      includeResolved: bool(r.openPoints?.includeResolved, d.openPoints.includeResolved),
      groupBy: r.openPoints?.groupBy === 'priority' ? 'priority' : 'none',
      includeDescription: bool(r.openPoints?.includeDescription, d.openPoints.includeDescription),
    },
    notes: {
      periodDays: Number.isFinite(periodDays) && periodDays >= 0 ? Math.floor(periodDays) : d.notes.periodDays,
      includeMeetings: bool(r.notes?.includeMeetings, d.notes.includeMeetings),
    },
    planColumns,
  }
}

// ─── CSS ──────────────────────────────────────────────────────────────────────

const STANDARD_CSS = `
* { box-sizing: border-box; margin: 0; padding: 0; }

body {
  font-family: 'Inter', 'Arimo', Arial, sans-serif;
  font-size: 13px;
  color: #1C1917;
  background: #fff;
  line-height: 1.6;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}

.page { max-width: 794px; margin: 0 auto; padding: 40px 44px; }

@media print {
  body { margin: 0; }
  .page { padding: 28px 32px; max-width: 100%; }
  .no-break { page-break-inside: avoid; break-inside: avoid; }
  .page-break { page-break-before: always; break-before: always; }
  @page { margin: 0; size: A4; }
}

/* CABEÇALHO */
.report-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  padding-bottom: 18px;
  border-bottom: 2px solid #1C1917;
  margin-bottom: 28px;
}
.report-logo {
  font-family: 'Manrope', sans-serif;
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 10px;
  color: #1C1917;
}
.report-logo span { color: #E8590C; }
.report-title {
  font-family: 'Lora', serif;
  font-style: italic;
  font-weight: 600;
  font-size: 24px;
  color: #1C1917;
  margin-bottom: 6px;
  line-height: 1.2;
}
.report-meta {
  font-size: 12px;
  color: #A8A29E;
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.report-meta span { white-space: nowrap; }
.report-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.report-chip { border: 1px solid #E7E5E4; border-radius: 6px; padding: 3px 9px; font-size: 11px; color: #57534E; font-weight: 500; }
.report-chip-status { background: #1C1917; border-color: #1C1917; color: #fff; font-weight: 600; }
.comment-box { border-left: 3px solid #E8590C; background: #FAFAF9; padding: 10px 14px; border-radius: 0 6px 6px 0; margin-top: 0; }
.health { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; font-weight: 500; }
.health-dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; background: #A8A29E; }
.health-green .health-dot { background: #16A34A; }
.health-yellow .health-dot { background: #D97706; }
.health-red .health-dot { background: #DC2626; }
.text-small-muted { font-size: 11px; color: #A8A29E; font-weight: 400; }
.group-row td { background: #FAFAF9; font-weight: 600; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: #78716C; }
.note-item { margin-bottom: 12px; }
.note-head { font-weight: 600; color: #1C1917; }
.note-date { color: #A8A29E; font-weight: 400; margin-right: 8px; }
.report-date-block { text-align: right; }
.report-date-label {
  font-family: 'Manrope', sans-serif;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: .06em;
  color: #A8A29E;
  margin-bottom: 3px;
}
.report-date-val { font-size: 13px; font-weight: 500; color: #1C1917; }

/* SEÇÕES */
.section { margin-bottom: 28px; }
.section-title {
  font-family: 'Manrope', sans-serif;
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: .07em;
  color: #A8A29E;
  border-bottom: 0.5px solid #E7E5E4;
  padding-bottom: 6px;
  margin-bottom: 14px;
}

/* CARDS DE RESUMO */
.summary-grid { display: grid; grid-template-columns: repeat(4,1fr); gap: 10px; }
.summary-card { background: #F5F4F2; border-radius: 8px; padding: 12px 14px; }
.summary-label {
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: .05em;
  color: #A8A29E;
  margin-bottom: 5px;
  font-weight: 500;
}
.summary-value {
  font-family: 'Manrope', sans-serif;
  font-size: 18px;
  font-weight: 600;
  color: #1C1917;
  line-height: 1.2;
}
.summary-value.status-prog { color: #E8590C; }
.summary-value.status-late { color: #991B1B; }
.summary-value.status-done { color: #166534; }
.summary-value.muted { color: #A8A29E; font-size: 14px; padding-top: 3px; }

/* TABELAS */
table { width: 100%; border-collapse: collapse; font-size: 12px; }
th {
  font-family: 'Manrope', sans-serif;
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: .04em;
  color: #A8A29E;
  padding: 6px 12px;
  text-align: left;
  background: #F5F4F2;
  border-bottom: 0.5px solid #E7E5E4;
  white-space: nowrap;
  vertical-align: middle;
}
td {
  padding: 8px 12px;
  border-bottom: 0.5px solid #E7E5E4;
  vertical-align: middle;
  line-height: 1.4;
}
tr:last-child td { border-bottom: none; }

/* LINHAS DE FASE */
.phase-row td {
  background: #F5F4F2;
  font-family: 'Manrope', sans-serif;
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: .05em;
  color: #57534E;
  padding: 6px 12px;
  border-bottom: 0.5px solid #E7E5E4;
}

/* LINHAS DE MILESTONE */
.milestone-row td { background: #FFFBEB; }
.milestone-diamond {
  color: #78350F;
  font-size: 11px;
  margin-right: 5px;
  display: inline-block;
  vertical-align: middle;
  line-height: 1;
}
.milestone-name { font-weight: 500; vertical-align: middle; }

/* PILLS */
.pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 500;
  padding: 2px 8px;
  border-radius: 20px;
  white-space: nowrap;
  line-height: 1.4;
  vertical-align: middle;
}
.pill-done { background: #F0FDF4; color: #166534; }
.pill-prog { background: #FEF0E8; color: #C84B08; }
.pill-pend { background: #F5F4F2; color: #A8A29E; }
.pill-late { background: #FEF2F2; color: #991B1B; }
.pill-mon  { background: #FFFBEB; color: #78350F; }

/* BULLETS */
.bullet { display: inline-block; width: 9px; height: 9px; border-radius: 50%; vertical-align: middle; flex-shrink: 0; }
.bullet-done { background: #166534; }
.bullet-pend { background: #D6D3D1; }
.bullet-late { background: #E24B4A; }

/* CHARTER */
.charter-table { width: 100%; }
.charter-table td { padding: 8px 0; border-bottom: 0.5px solid #E7E5E4; vertical-align: top; line-height: 1.55; }
.charter-table tr:last-child td { border-bottom: none; }
.charter-doc { font-size: 12px; color: #57534E; line-height: 1.55; margin-top: 10px; }
.charter-doc h1, .charter-doc h2, .charter-doc h3 { color: #1C1917; font-weight: 600; margin: 12px 0 4px; }
.charter-doc h1 { font-size: 15px; } .charter-doc h2 { font-size: 13px; } .charter-doc h3 { font-size: 12px; }
.charter-doc p { margin: 4px 0; }
.charter-doc ul { list-style: disc; padding-left: 18px; margin: 4px 0; }
.charter-doc ol { list-style: decimal; padding-left: 18px; margin: 4px 0; }
.charter-doc blockquote { border-left: 3px solid #D6D3D1; padding-left: 8px; margin: 6px 0; }
.charter-doc table { border-collapse: collapse; margin: 6px 0; }
.charter-doc th, .charter-doc td { border: 1px solid #E7E5E4; padding: 3px 6px; }
.charter-doc code { background: #F5F5F4; padding: 0 3px; border-radius: 3px; }
.charter-label {
  font-family: 'Manrope', sans-serif;
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: .05em;
  color: #A8A29E;
  width: 130px;
  padding-right: 16px;
  vertical-align: top;
  padding-top: 9px;
}
.charter-value { font-size: 12px; color: #57534E; }

/* BARRAS DE ATRASO */
.delay-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.delay-block { background: #F5F4F2; border-radius: 8px; padding: 12px 14px; }
.delay-block-title {
  font-family: 'Manrope', sans-serif;
  font-size: 11px;
  font-weight: 600;
  color: #57534E;
  margin-bottom: 10px;
}
.bar-row { display: flex; align-items: center; gap: 10px; margin-bottom: 7px; }
.bar-label { font-size: 11px; color: #57534E; width: 100px; flex-shrink: 0; }
.bar-track { flex: 1; height: 5px; background: #E7E5E4; border-radius: 3px; overflow: hidden; }
.bar-fill { height: 5px; border-radius: 3px; }
.bar-val { font-size: 11px; font-weight: 500; color: #1C1917; width: 32px; text-align: right; }

/* RISCOS */
.risk-row { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 0.5px solid #E7E5E4; }
.risk-row:last-child { border-bottom: none; }
.risk-flag { width: 8px; height: 8px; border-radius: 2px; flex-shrink: 0; }
.risk-flag-r { background: #E24B4A; }
.risk-flag-o { background: #F59E0B; }
/* PONTOS EM ABERTO: cada ponto é um tbody (título + descrição em linha própria, com a largura toda) */
.op-table tbody tr:last-child td { border-bottom: 0.5px solid #E7E5E4; }
.op-table tbody:last-child tr:last-child td { border-bottom: none; }
.op-table th:first-child { width: 36%; }
.op-table tr.op-has-desc td { border-bottom: none; padding-bottom: 2px; }
td.op-desc { padding: 0 12px 10px; font-size: 11px; color: #57534E; line-height: 1.5; }
.op-desc p { margin: 0 0 4px; }
.op-desc p:last-child { margin-bottom: 0; }
.op-desc ul, .op-desc ol { margin: 2px 0 4px; padding-left: 18px; }
.risk-desc { flex: 1; font-size: 12px; color: #1C1917; line-height: 1.4; }
.risk-owner { font-size: 11px; color: #A8A29E; flex-shrink: 0; padding-left: 10px; }

/* RODAPÉ */
.report-footer {
  border-top: 0.5px solid #E7E5E4;
  padding-top: 12px;
  margin-top: 28px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 11px;
  color: #A8A29E;
}

/* UTILITÁRIOS */
.text-muted    { color: #A8A29E; }
.text-danger   { color: #991B1B; font-weight: 500; }
.text-success  { color: #166534; }
.font-medium   { font-weight: 500; }
.indent        { padding-left: 24px !important; }
`

const PLOOMES_OVERRIDES = `
/* ── Ploomes cover ── */
.ploomes-cover {
  background: #1E0C45;
  padding: 36px 44px;
}
.ploomes-logo-row { display: flex; align-items: center; gap: 8px; margin-bottom: 28px; }
.ploomes-logo-text { font-family: 'Manrope', sans-serif; font-size: 15px; font-weight: 600; color: #fff; }
.ploomes-report-label {
  font-family: 'Manrope', sans-serif;
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: .07em;
  color: #7443F6;
  margin-bottom: 12px;
}
.ploomes-project-name {
  font-family: 'Lora', serif;
  font-style: italic;
  font-weight: 600;
  font-size: 28px;
  color: #fff;
  line-height: 1.2;
  margin-bottom: 10px;
}
.ploomes-meta { font-size: 12px; color: #DBD4FF; margin-bottom: 24px; display: flex; gap: 12px; flex-wrap: wrap; }
.ploomes-meta span { white-space: nowrap; }
.ploomes-chips { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 28px; }
.ploomes-chip {
  border: 1px solid rgba(255,255,255,.15);
  background: rgba(116,67,246,.2);
  border-radius: 6px;
  padding: 5px 12px;
  font-size: 12px;
  color: #DBD4FF;
  font-weight: 500;
}
.ploomes-chip-status {
  background: #7443F6;
  border-radius: 6px;
  padding: 5px 12px;
  font-size: 12px;
  color: #fff;
  font-weight: 600;
}
.ploomes-cover-footer {
  border-top: 1px solid rgba(255,255,255,.1);
  padding-top: 14px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 11px;
  color: #7B6FA0;
}
.ploomes-cover-footer .brand { color: #7443F6; font-weight: 600; }

/* ── Ploomes body overrides ── */
.ploomes-body .section-title { color: #7443F6; border-bottom: 1.5px solid #EBE5FF; }
.ploomes-body .summary-card  { background: #F7F5FF; border: 1px solid #EBE5FF; }
.ploomes-body th { background: #F7F5FF; border-bottom: 1.5px solid #EBE5FF; }
.ploomes-body td { border-bottom: 0.5px solid #EBE5FF; }
.ploomes-body tr:last-child td { border-bottom: none; }
.ploomes-body .phase-row td { background: #F7F5FF; color: #7443F6; border-bottom: 0.5px solid #EBE5FF; }
.ploomes-body .milestone-row td { background: #F0ECFF; }
.ploomes-body .milestone-diamond { color: #7443F6; }
.ploomes-body .delay-block { background: #F7F5FF; }
.ploomes-body .pill-prog { background: #EDE8FF; color: #5B32D6; }
.ploomes-body .risk-row { border-bottom-color: #EBE5FF; }
.ploomes-body .charter-table td { border-bottom-color: #EBE5FF; }
.ploomes-body .report-footer { border-top-color: #EBE5FF; }

/* ── Ploomes footer ── */
.ploomes-footer {
  background: #1E0C45;
  padding: 16px 44px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 11px;
  color: #7B6FA0;
}
.ploomes-footer .brand { color: #7443F6; font-weight: 600; }

@media print {
  .ploomes-cover { padding: 28px 32px; }
  .ploomes-footer { padding: 12px 32px; }
}
`

// ─── helpers ──────────────────────────────────────────────────────────────────

/** Tradutor do report em montagem (o idioma escolhido); fora de uma montagem usa o do app. */
let reportT: ((key: string, opts?: Record<string, unknown>) => string) | null = null
let reportLang = 'pt'

function t(key: string, opts?: Record<string, unknown>): string {
  return (reportT ?? (i18n.t.bind(i18n) as unknown as (k: string, o?: Record<string, unknown>) => string))(key, opts)
}

function esc(str: string | undefined | null): string {
  if (!str) return ''
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function fmtDate(iso: string | undefined, fmt: string): string {
  if (!iso) return '—'
  const [y, m, d] = iso.substring(0, 10).split('-')
  return fmt === 'MM/DD/YYYY' ? `${m}/${d}/${y}` : `${d}/${m}/${y}`
}

/** Fases que contam no report: sem a fase-balde dos itens ocultos. */
function reportPhases(project: Project): Phase[] {
  return project.phases.filter((ph) => !ph.isUnassigned)
}
/** Itens que aparecem no plano do projeto (os ocultos do plano ficam de fora do report). */
const inPlan = (e: Entry) => !e.hiddenFromPlan

/** Hoje no relógio de quem gera (toISOString daria o dia seguinte depois das 21h em São Paulo). */
function todayISO(): string {
  return localTodayISO()
}

function localISO(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
/** Dia (no relógio local) de um instante ISO. */
const localDateOf = (iso: string): string => localISO(new Date(iso))
function addDaysISO(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00`)
  d.setDate(d.getDate() + n)
  return localISO(d)
}

/** Frentes que entram: sem a fase-balde e só as escolhidas na configuração (todas, se nada foi escolhido). */
function selectedPhases(project: Project, config: ReportConfig): Phase[] {
  const ids = config.phaseIds
  return reportPhases(project).filter((ph) => !ids || ids.includes(ph.id))
}

function todayFormatted(fmt: string): string {
  return fmtDate(todayISO(), fmt)
}

function nowFormatted(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function pillClass(status: string): string {
  switch (status) {
    case 'done':        case 'closed':    return 'pill-done'
    case 'in_progress':                   return 'pill-prog'
    case 'pending':     case 'planning':  return 'pill-pend'
    case 'blocked':     case 'overdue':   return 'pill-late'
    case 'delayed':     case 'mitigated': case 'accepted': return 'pill-mon'
    default: return 'pill-pend'
  }
}

function pill(status: string, label: string): string {
  return `<span class="pill ${pillClass(status)}">${esc(label)}</span>`
}

function varHtml(variance: number | undefined): string {
  if (variance === undefined) return '<span class="text-muted">—</span>'
  if (variance === 0)         return '<span class="text-muted">0</span>'
  if (variance > 0)           return `<span class="text-danger">+${variance}d</span>`
  return `<span class="text-success">${variance}d</span>`
}

// ─── section builders ─────────────────────────────────────────────────────────

function buildSummarySection(project: Project, settings: AppSettings): string {
  const dur      = projectDurationDays(project, settings.holidays)
  const range    = projectDateRange(project)
  const status   = project.status
  const delayed  = isProjectDelayed(project, settings.holidays)
  const statusLabel = delayed ? `${t(`project.${status}`)} · ${t('project.delayed')}` : t(`project.${status}`)

  const statusClass = delayed ? 'status-late'
    : status === 'in_progress' ? 'status-prog'
    : status === 'done'    ? 'status-done'
    : ''

  const totalDelay = project.delayLog.reduce((s, e) => s + Math.max(0, e.days), 0)
  const hasBaseline = !!project.baselineSetAt

  const varianceContent = hasBaseline
    ? totalDelay > 0
      ? `<span class="text-danger">+${totalDelay} ${t('report.days')}</span>`
      : `<span class="text-muted">0 ${t('report.days')}</span>`
    : `<span class="muted" style="font-size:12px;font-style:italic;">${t('report.noBaseline')}</span>`

  const cards = [
    {
      label: t('report.currentStatus'),
      html: `<div class="summary-value ${statusClass}">${esc(statusLabel)}</div>`,
    },
    {
      label: t('report.totalDuration'),
      html: `<div class="summary-value">${dur !== undefined ? `${dur} ${t('report.workingDays')}` : '—'}</div>`,
    },
    {
      label: t('report.totalVariance'),
      html: `<div class="summary-value">${varianceContent}</div>`,
    },
    {
      label: t('report.projectedEnd'),
      html: `<div class="summary-value">${range.end ? fmtDate(range.end, settings.dateFormat) : '—'}</div>`,
    },
  ]

  const cardHtml = cards.map((c) => `
    <div class="summary-card no-break">
      <div class="summary-label">${c.label}</div>
      ${c.html}
    </div>
  `).join('')

  return `
    <div class="section no-break">
      <div class="section-title">${t('report.summary')}</div>
      <div class="summary-grid">${cardHtml}</div>
    </div>
  `
}

function buildTeamSection(project: Project): string {
  if (project.team.length === 0) return ''

  const rows = project.team.map((m) => `
    <tr class="no-break">
      <td class="font-medium">${esc(m.name)}</td>
      <td>${esc(m.role)}</td>
      <td class="text-muted">${esc(m.email) || '—'}</td>
    </tr>
  `).join('')

  return `
    <div class="section">
      <div class="section-title">${t('tabs.team')}</div>
      <table>
        <thead>
          <tr><th>${t('team.name')}</th><th>${t('team.role')}</th><th>${t('team.email')}</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `
}

function buildCharterSection(project: Project): string {
  const charter = project.charter
  // Com o documento (editor de blocos) o texto longo vem dele; sponsor e budget continuam campos curtos.
  // Sem documento ainda (projeto antigo que ninguém abriu), mostra os campos no formato antigo.
  const docHtml = project.charterDoc ? markdownToSafeHtml(project.charterDoc) : ''
  if (!charter && !docHtml) return ''

  type CharterKey = keyof ProjectCharter
  const fields: { key: CharterKey; labelKey: string }[] = [
    { key: 'sponsor',         labelKey: 'charter.sponsor' },
    ...(docHtml ? [] : [
      { key: 'objectives' as CharterKey,      labelKey: 'charter.objectives' },
      { key: 'scope' as CharterKey,           labelKey: 'charter.scope' },
      { key: 'outOfScope' as CharterKey,      labelKey: 'charter.outOfScope' },
      { key: 'successCriteria' as CharterKey, labelKey: 'charter.successCriteria' },
      { key: 'constraints' as CharterKey,     labelKey: 'charter.constraints' },
      { key: 'assumptions' as CharterKey,     labelKey: 'charter.assumptions' },
    ]),
    { key: 'budget',          labelKey: 'charter.budget' },
  ]

  const rows = charter
    ? fields
        .filter((f) => charter[f.key])
        .map((f) => `
      <tr>
        <td class="charter-label">${t(f.labelKey)}</td>
        <td class="charter-value" style="white-space:pre-wrap;">${esc(charter[f.key] as string)}</td>
      </tr>
    `).join('')
    : ''

  if (!rows && !docHtml) return ''

  return `
    <div class="section">
      <div class="section-title">${t('charter.title')}</div>
      ${rows ? `<table class="charter-table"><tbody>${rows}</tbody></table>` : ''}
      ${docHtml ? `<div class="charter-doc">${docHtml}</div>` : ''}
    </div>
  `
}

function buildMilestonesSection(project: Project, settings: AppSettings, config: ReportConfig): string {
  const today = todayISO()
  const milestones: Array<Entry & { phaseName: string }> = []
  for (const ph of selectedPhases(project, config)) {
    for (const e of ph.entries) {
      if (e.type === 'milestone' && inPlan(e)) milestones.push({ ...e, phaseName: ph.name })
    }
  }
  if (milestones.length === 0) return ''

  const rows = milestones.map((m) => {
    const plannedDate = m.plannedDate ?? m.plannedEnd
    const done    = m.status === 'done' || !!m.actualEnd
    const overdue = !done && !!plannedDate && today > plannedDate
    // A etapa é a que o marco tem (Bloqueado aparece como Bloqueado); o atraso vai como etiqueta ao lado.
    const stage     = done ? 'done' : m.status
    const bulletCls = done ? 'bullet-done' : overdue || m.status === 'blocked' ? 'bullet-late' : 'bullet-pend'
    const variance  = computeVariance(m, settings.holidays)

    return `
      <tr class="no-break">
        <td style="width:20px;padding-right:4px;"><span class="bullet ${bulletCls}"></span></td>
        <td class="font-medium">${esc(m.name)}</td>
        <td>${esc(m.phaseName)}</td>
        <td style="white-space:nowrap;">${plannedDate ? fmtDate(plannedDate, settings.dateFormat) : `<span class="text-muted">${t('report.dateTbd')}</span>`}</td>
        <td style="text-align:right;white-space:nowrap;">${varHtml(variance)}</td>
        <td>${pill(stage, t(`entry.${stage}`))}${overdue ? ` ${pill('overdue', t('status.overdue'))}` : ''}</td>
      </tr>
    `
  }).join('')

  return `
    <div class="section no-break">
      <div class="section-title">${t('report.milestones')}</div>
      <table>
        <thead>
          <tr>
            <th style="width:20px;padding-right:4px;"></th>
            <th>${t('report.name')}</th>
            <th>${t('report.phase')}</th>
            <th>${t('report.planEnd')}</th>
            <th style="text-align:right;">${t('report.variance')}</th>
            <th>${t('report.status')}</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `
}

function buildPlanSection(project: Project, settings: AppSettings, config: ReportConfig): string {
  const pc = config.planColumns
  const nameMap = new Map<string, string>()
  const addNames = (entries: Entry[]) => {
    for (const e of entries) { nameMap.set(e.id, e.name); addNames(e.subtasks) }
  }
  for (const ph of project.phases) addNames(ph.entries)

  type ColDef = { key: string; label: string; width?: string; align?: 'right' }
  const cols: ColDef[] = [{ key: 'name', label: t('report.name') }]
  if (pc.type)          cols.push({ key: 'type',          label: t('report.type'),             width: '65px' })
  if (pc.responsible)   cols.push({ key: 'responsible',   label: t('report.responsible'),      width: '110px' })
  if (pc.deps)          cols.push({ key: 'deps',          label: t('report.colDeps'),          width: '90px' })
  if (pc.plannedStart)  cols.push({ key: 'plannedStart',  label: t('report.planStart'),        width: '80px' })
  if (pc.plannedEnd)    cols.push({ key: 'plannedEnd',    label: t('report.planEnd'),          width: '80px' })
  if (pc.baselineStart) cols.push({ key: 'baselineStart', label: t('report.colBaselineStart'), width: '75px' })
  if (pc.baselineEnd)   cols.push({ key: 'baselineEnd',   label: t('report.colBaselineEnd'),   width: '75px' })
  if (pc.duration)      cols.push({ key: 'duration',      label: t('report.duration'),         width: '65px', align: 'right' })
  if (pc.variance)      cols.push({ key: 'variance',      label: t('report.variance'),         width: '65px', align: 'right' })
  if (pc.status)        cols.push({ key: 'status',        label: t('report.status'),           width: '90px' })

  const colgroup = cols.map((c) =>
    c.key === 'name'
      ? `<col style="min-width:160px;">`
      : `<col style="width:${c.width};">`
  ).join('')

  const headers = cols.map((c) =>
    `<th${c.align === 'right' ? ' style="text-align:right;"' : ''}>${c.label}</th>`
  ).join('')

  const bodyRows: string[] = []

  for (const phase of selectedPhases(project, config)) {
    bodyRows.push(`
      <tr class="phase-row no-break">
        <td colspan="${cols.length}">${esc(phase.name)}</td>
      </tr>
    `)

    const renderEntry = (e: Entry, indent: number) => {
      const isMilestone = e.type === 'milestone'
      const isMeeting   = e.type === 'meeting'
      const isTask      = e.type === 'task'

      const trClass = `no-break${isMilestone ? ' milestone-row' : ''}`
      const nameCell = isMilestone
        ? `<span class="milestone-diamond">&#9670;</span><span class="milestone-name">${esc(e.name)}</span>`
        : esc(e.name)

      const plannedStart = isTask ? e.plannedStart : e.plannedDate
      const plannedEnd   = isTask ? e.plannedEnd   : e.plannedDate

      const durContent = isMilestone ? '<span class="text-muted">—</span>'
        : isTask && e.durationDays  ? `<span class="text-muted">${e.durationDays}d</span>`
        : isMeeting && e.durationHours ? `<span class="text-muted">${e.durationHours}h</span>`
        : '<span class="text-muted">—</span>'

      const variance  = computeVariance(e, settings.holidays)
      const typeLabel = isMilestone ? t('report.milestone') : isMeeting ? t('report.meeting') : t('report.task')
      const depsText  = e.dependsOn.length > 0
        ? e.dependsOn.map((id) => esc(nameMap.get(id) ?? id)).join(', ')
        : '—'

      const namePadding = indent > 0 ? ` class="indent"` : ''

      const cells = cols.map((col) => {
        switch (col.key) {
          case 'name':
            return `<td${namePadding}>${nameCell}</td>`
          case 'type':
            return `<td class="text-muted">${typeLabel}</td>`
          case 'responsible':
            return `<td>${esc(e.responsible) || '<span class="text-muted">—</span>'}</td>`
          case 'deps':
            return `<td class="text-muted">${depsText}</td>`
          case 'plannedStart':
            return `<td style="white-space:nowrap;">${isMilestone ? '<span class="text-muted">—</span>' : fmtDate(plannedStart, settings.dateFormat)}</td>`
          case 'plannedEnd':
            return `<td style="white-space:nowrap;">${fmtDate(plannedEnd, settings.dateFormat)}</td>`
          case 'baselineStart': {
            const bl = isTask ? e.baselineStart : e.baselineDate
            return `<td class="text-muted" style="white-space:nowrap;">${fmtDate(bl, settings.dateFormat)}</td>`
          }
          case 'baselineEnd': {
            const bl = isTask ? e.baselineEnd : e.baselineDate
            return `<td class="text-muted" style="white-space:nowrap;">${fmtDate(bl, settings.dateFormat)}</td>`
          }
          case 'duration':
            return `<td style="text-align:right;">${durContent}</td>`
          case 'variance':
            return `<td style="text-align:right;">${varHtml(variance)}</td>`
          case 'status':
            // Atraso é calculado pela data e aparece ao lado da etapa (a tarefa pode estar atrasada em qualquer etapa).
            return `<td>${pill(e.status, t(`entry.${e.status}`))}${isLate(e, todayISO()) ? ` ${pill('overdue', t('status.overdue'))}` : ''}</td>`
          default: return '<td></td>'
        }
      }).join('')

      bodyRows.push(`<tr class="${trClass}">${cells}</tr>`)
      for (const sub of e.subtasks) renderEntry(sub, indent + 1)
    }

    for (const entry of phase.entries.filter(inPlan)) renderEntry(entry, 0)
  }

  const needsPageBreak = config.sections.summary || config.sections.team || config.sections.charter || config.sections.milestones
  const sectionClass = `section${needsPageBreak ? ' page-break' : ''}`

  return `
    <div class="${sectionClass}">
      <div class="section-title">${t('report.plan')}</div>
      <table style="table-layout:auto;">
        <colgroup>${colgroup}</colgroup>
        <thead><tr>${headers}</tr></thead>
        <tbody>${bodyRows.join('')}</tbody>
      </table>
    </div>
  `
}

function buildDelaySection(project: Project, settings: AppSettings, layout: 'standard' | 'ploomes'): string {
  if (project.delayLog.length === 0) return ''

  const log = [...project.delayLog].sort((a, b) => b.date.localeCompare(a.date))

  const respSums: Record<string, number> = {}
  const typeSums: Record<string, number> = {}
  for (const e of log) {
    if (e.days > 0) {
      respSums[e.responsibility] = (respSums[e.responsibility] ?? 0) + e.days
      typeSums[e.type] = (typeSums[e.type] ?? 0) + e.days
    }
  }

  const RESP_LABELS: Record<string, string> = {
    internal: t('delay.internal'), client_business: t('delay.client_business'),
    client_it: t('delay.client_it'), client_provider: t('delay.client_provider'),
  }
  const RESP_COLORS: Record<string, string> = layout === 'ploomes'
    ? { internal: '#7443F6', client_business: '#F59E0B', client_it: '#E24B4A', client_provider: '#378ADD' }
    : { internal: '#E8590C', client_business: '#F59E0B', client_it: '#E24B4A', client_provider: '#378ADD' }

  const TYPE_LABELS: Record<string, string> = {
    execution: t('delay.execution'), definition: t('delay.definition'), planning: t('delay.planning'),
  }
  const TYPE_COLORS: Record<string, string> = {
    execution: '#A8A29E', definition: '#378ADD', planning: '#7443F6',
  }

  const barChart = (sums: Record<string, number>, labels: Record<string, string>, colors: Record<string, string>) => {
    const total = Object.values(sums).reduce((s, v) => s + v, 0)
    return Object.entries(sums).sort(([, a], [, b]) => b - a).map(([k, v]) => {
      const pct = Math.round((v / Math.max(1, total)) * 100)
      return `
        <div class="bar-row">
          <span class="bar-label">${esc(labels[k] ?? k)}</span>
          <div class="bar-track"><div class="bar-fill" style="background:${colors[k] ?? '#A8A29E'};width:${pct}%;"></div></div>
          <span class="bar-val">${v}d</span>
        </div>
      `
    }).join('')
  }

  let chartsHtml = ''
  if (Object.keys(respSums).length > 0) {
    chartsHtml = `
      <div class="delay-grid" style="margin-bottom:16px;">
        <div class="delay-block no-break">
          <div class="delay-block-title">${t('report.byResponsibility')}</div>
          ${barChart(respSums, RESP_LABELS, RESP_COLORS)}
        </div>
        <div class="delay-block no-break">
          <div class="delay-block-title">${t('report.byType')}</div>
          ${barChart(typeSums, TYPE_LABELS, TYPE_COLORS)}
        </div>
      </div>
    `
  }

  const tableRows = log.map((entry) => {
    const daysCls = entry.days > 0 ? 'text-danger' : 'text-success'
    const prefix  = entry.days > 0 ? '+' : ''
    const respLabel = RESP_LABELS[entry.responsibility] ?? entry.responsibility
    const typeLabel = TYPE_LABELS[entry.type] ?? entry.type
    return `
      <tr class="no-break">
        <td class="text-muted" style="white-space:nowrap;">${fmtDate(entry.date, settings.dateFormat)}</td>
        <td>${esc(entry.entryName)}</td>
        <td style="text-align:right;white-space:nowrap;"><span class="${daysCls}">${prefix}${entry.days}d</span></td>
        <td>${esc(respLabel)}</td>
        <td class="text-muted">${esc(typeLabel)}</td>
        <td class="text-muted">${esc(markdownToPlainText(entry.description)) || '—'}</td>
      </tr>
    `
  }).join('')

  return `
    <div class="section">
      <div class="section-title">${t('tabs.delayLog')}</div>
      ${chartsHtml}
      <table>
        <thead>
          <tr>
            <th>${t('delay.date')}</th>
            <th>${t('delay.selectEntry')}</th>
            <th style="text-align:right;">${t('delay.days')}</th>
            <th>${t('delay.responsibility')}</th>
            <th>${t('delay.type')}</th>
            <th>${t('delay.description')}</th>
          </tr>
        </thead>
        <tbody>${tableRows}</tbody>
      </table>
    </div>
  `
}

function buildRisksSection(project: Project): string {
  const openRisks = project.risks.filter((r) => r.status !== 'closed')
  if (openRisks.length === 0) return ''

  const items = openRisks.map((r) => {
    const flag  = r.score >= 6 ? 'critical' : r.score >= 3 ? 'warning' : 'none'
    const flagCls = flag === 'critical' ? 'risk-flag-r' : flag === 'warning' ? 'risk-flag-o' : ''
    return `
      <div class="risk-row no-break">
        <span class="risk-flag ${flagCls}"></span>
        <span class="risk-desc">${esc(markdownToPlainText(r.description))}</span>
        <span class="risk-owner">${esc(r.owner) || '—'}</span>
        ${pill(r.status, esc(r.status))}
      </div>
    `
  }).join('')

  return `
    <div class="section">
      <div class="section-title">${t('report.openRisks')}</div>
      <div>${items}</div>
    </div>
  `
}

// ─── seções novas: comentário, status por frente, visão geral, pontos em aberto, notas e atas, blocos ──

const rich = (md: string) => markdownToSafeHtml(md)

function buildCommentSection(config: ReportConfig): string {
  if (!config.comment.trim()) return ''
  return `
    <div class="section">
      <div class="section-title">${t('report.secComment')}</div>
      <div class="comment-box charter-doc">${rich(config.comment)}</div>
    </div>
  `
}

function buildBlockSection(block: ReportTextBlock): string {
  if (!block.title.trim() && !block.text.trim()) return ''
  return `
    <div class="section">
      ${block.title.trim() ? `<div class="section-title">${esc(block.title)}</div>` : ''}
      <div class="charter-doc" style="margin-top:0;">${rich(block.text)}</div>
    </div>
  `
}

function buildOverviewSection(project: Project): string {
  const html = project.overview ? rich(project.overview) : ''
  if (!html) return ''
  return `
    <div class="section">
      <div class="section-title">${t('report.secOverview')}</div>
      <div class="charter-doc" style="margin-top:0;">${html}</div>
    </div>
  `
}

/** Data-alvo da frente: a do marco mais tardio da fase; "A definir" enquanto algum marco aberto não tem data. */
function phaseTarget(phase: Phase, fmt: string): string {
  const ms = phase.entries.filter((e) => e.type === 'milestone' && inPlan(e))
  if (ms.length === 0) return '<span class="text-muted">—</span>'
  const dateOf = (m: Entry) => m.plannedDate ?? m.plannedEnd
  const undated = ms.some((m) => m.status !== 'done' && !m.actualEnd && !dateOf(m))
  const dates = ms.map(dateOf).filter((d): d is string => !!d).sort()
  if (undated || dates.length === 0) return `<span class="text-muted">${t('report.dateTbd')}</span>`
  return fmtDate(dates[dates.length - 1], fmt)
}

function withWhomText(sides: PhaseSide[] | undefined): string {
  if (!sides?.length) return '<span class="text-muted">—</span>'
  return sides.map((sd, i) => `${i > 0 ? `${t('report.sideThen')} ` : ''}${esc(t(`report.side_${sd}`))}`).join(', ')
}

function buildPhaseStatusSection(project: Project, settings: AppSettings, config: ReportConfig): string {
  const phases = selectedPhases(project, config)
  if (!phases.some((ph) => ph.statusInfo)) return ''
  const dash = '<span class="text-muted">—</span>'
  const rows = phases.map((ph) => {
    const st = ph.statusInfo
    const health = st?.health
      ? `<span class="health health-${st.health}"><span class="health-dot"></span>${esc(t(`report.health_${st.health}`))}</span>`
      : dash
    const updated = st?.updatedAt ? `<div class="text-small-muted">${t('report.updatedOn')} ${fmtDate(localDateOf(st.updatedAt), settings.dateFormat)}</div>` : ''
    return `
      <tr class="no-break">
        <td class="font-medium">${esc(ph.name)}${updated}</td>
        <td>${health}</td>
        <td>${st?.situation ? esc(t(`report.sit_${st.situation}`)) : dash}</td>
        <td>${esc(st?.summary) || dash}</td>
        <td>${esc(st?.nextStep) || dash}</td>
        <td style="white-space:nowrap;">${phaseTarget(ph, settings.dateFormat)}</td>
        <td>${withWhomText(st?.withWhom)}</td>
      </tr>
    `
  }).join('')
  return `
    <div class="section">
      <div class="section-title">${t('report.secPhaseStatus')}</div>
      <table style="table-layout:auto;">
        <thead>
          <tr>
            <th>${t('report.colFront')}</th><th>${t('report.colHealth')}</th><th>${t('report.colSituation')}</th>
            <th>${t('report.colSummary')}</th><th>${t('report.colNextStep')}</th><th>${t('report.colTarget')}</th><th>${t('report.colWithWhom')}</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `
}

const PRIORITY_RANK: Record<string, number> = { high: 0, medium: 1, low: 2 }
const PRIORITY_PILL: Record<string, string> = { high: 'pill-late', medium: 'pill-mon', low: 'pill-pend' }

function buildOpenPointsSection(project: Project, settings: AppSettings, config: ReportConfig): string {
  const today = todayISO()
  const cutoff = addDaysISO(today, -30)
  const frontIds = config.phaseIds
  const points = (project.openPoints ?? []).filter((op) =>
    (op.status === 'open' || (config.openPoints.includeResolved && !!op.resolvedAt && localDateOf(op.resolvedAt) >= cutoff))
    // frente não escolhida fica de fora; ponto sem frente entra sempre
    && (!frontIds || !op.linkedPhaseId || frontIds.includes(op.linkedPhaseId)))
  if (points.length === 0) return ''
  const showKind = points.some((op) => op.kind)
  const showSide = points.some((op) => op.side)
  const phaseNames = new Map(project.phases.map((ph) => [ph.id, ph.name]))
  const colCount = 6 + (showKind ? 1 : 0) + (showSide ? 1 : 0)

  const entryNames = new Map<string, string>()
  const addNames = (entries: Entry[]) => { for (const e of entries) { entryNames.set(e.id, e.name); addNames(e.subtasks) } }
  for (const ph of project.phases) addNames(ph.entries)

  const sorted = [...points].sort((a, b) =>
    (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1)
    || (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9)
    || a.createdAt.localeCompare(b.createdAt))

  const row = (op: OpenPoint) => {
    const open = op.status === 'open'
    const days = open ? Math.max(0, Math.floor((Date.now() - new Date(op.createdAt).getTime()) / 86_400_000)) : undefined
    const overdue = open && !!op.dueDate && op.dueDate < today
    const desc = config.openPoints.includeDescription && op.description?.trim() ? rich(op.description) : ''
    return `<tbody class="no-break">
      <tr${desc ? ' class="op-has-desc"' : ''}>
        <td class="font-medium">${esc(op.title)}${open ? '' : ` ${pill('done', t('report.resolvedPill'))}`}${op.linkedPhaseId && phaseNames.get(op.linkedPhaseId) ? `<div class="text-small-muted">${esc(phaseNames.get(op.linkedPhaseId))}</div>` : ''}</td>
        ${showKind ? `<td>${op.kind ? esc(t(`report.kind_${op.kind}`)) : '<span class="text-muted">—</span>'}</td>` : ''}
        ${showSide ? `<td>${op.side ? esc(t(`report.side_${op.side}`)) : '<span class="text-muted">—</span>'}</td>` : ''}
        <td><span class="pill ${PRIORITY_PILL[op.priority] ?? 'pill-pend'}">${esc(t(`report.prio_${op.priority}`))}</span></td>
        <td>${esc(op.responsible) || '<span class="text-muted">—</span>'}</td>
        <td style="white-space:nowrap;">${op.dueDate ? `<span class="${overdue ? 'text-danger' : ''}">${fmtDate(op.dueDate, settings.dateFormat)}</span>` : '<span class="text-muted">—</span>'}</td>
        <td style="text-align:right;white-space:nowrap;">${days !== undefined ? `${days}d` : '<span class="text-muted">—</span>'}</td>
        <td>${esc(op.linkedEntryId ? entryNames.get(op.linkedEntryId) : '') || '<span class="text-muted">—</span>'}</td>
      </tr>${desc ? `
      <tr><td colspan="${colCount}" class="op-desc">${desc}</td></tr>` : ''}
    </tbody>`
  }

  let body = ''
  if (config.openPoints.groupBy === 'priority') {
    for (const prio of ['high', 'medium', 'low']) {
      const group = sorted.filter((op) => op.priority === prio)
      if (group.length === 0) continue
      body += `<tbody class="no-break"><tr class="group-row"><td colspan="${colCount}">${esc(t(`report.prio_${prio}`))} · ${group.length}</td></tr></tbody>${group.map(row).join('')}`
    }
  } else {
    body = sorted.map(row).join('')
  }

  return `
    <div class="section">
      <div class="section-title">${t('report.secOpenPoints')}</div>
      <table class="op-table" style="table-layout:auto;">
        <thead>
          <tr>
            <th>${t('report.colPoint')}</th>${showKind ? `<th>${t('report.colKind')}</th>` : ''}${showSide ? `<th>${t('report.colSide')}</th>` : ''}<th>${t('report.colPriority')}</th><th>${t('report.responsible')}</th>
            <th>${t('report.colDue')}</th><th style="text-align:right;">${t('report.colDaysOpen')}</th><th>${t('report.colImpacted')}</th>
          </tr>
        </thead>
        ${body}
      </table>
    </div>
  `
}

/** Notas manuais do diário e atas de reunião do período (os eventos automáticos do histórico ficam de fora). */
function buildNotesSection(project: Project, settings: AppSettings, config: ReportConfig): string {
  const days = config.notes.periodDays
  const cutoff = days > 0 ? addDaysISO(todayISO(), -days) : ''
  type Item = { date: string; label: string; title: string; body: string }
  const items: Item[] = []
  for (const h of project.history ?? []) {
    if (!h.isManualNote) continue
    const date = localDateOf(h.createdAt)
    if (cutoff && date < cutoff) continue
    items.push({ date, label: t('report.noteNote'), title: h.title, body: h.detail ? rich(h.detail) : '' })
  }
  if (config.notes.includeMeetings) {
    for (const m of project.meetings ?? []) {
      const date = m.date.slice(0, 10)
      if (cutoff && date < cutoff) continue
      const actions = m.items.length === 0 ? '' : `<ul>${m.items.map((it) => `<li><strong>${esc(t(`report.item_${it.type}`))}:</strong> ${esc(it.text)}${it.responsible ? ` — ${esc(it.responsible)}` : ''}${it.dueDate ? ` (${fmtDate(it.dueDate, settings.dateFormat)})` : ''}</li>`).join('')}</ul>`
      items.push({ date, label: t('report.noteMeeting'), title: m.title, body: `${m.notes ? rich(m.notes) : ''}${actions}` })
    }
  }
  if (items.length === 0) return ''
  items.sort((a, b) => b.date.localeCompare(a.date))
  return `
    <div class="section">
      <div class="section-title">${t('report.secNotes')}</div>
      ${items.map((it) => `
        <div class="note-item no-break">
          <div class="note-head"><span class="note-date">${fmtDate(it.date, settings.dateFormat)}</span>${esc(it.label)} · ${esc(it.title)}</div>
          ${it.body ? `<div class="charter-doc" style="margin-top:4px;">${it.body}</div>` : ''}
        </div>`).join('')}
    </div>
  `
}

/** Monta as seções na ordem escolhida; seção desligada ou sem conteúdo não deixa buraco. */
function renderSections(project: Project, settings: AppSettings, config: ReportConfig): string {
  const builders: Record<SectionKey, () => string> = {
    comment: () => buildCommentSection(config),
    summary: () => buildSummarySection(project, settings),
    phaseStatus: () => buildPhaseStatusSection(project, settings, config),
    overview: () => buildOverviewSection(project),
    team: () => buildTeamSection(project),
    charter: () => buildCharterSection(project),
    milestones: () => buildMilestonesSection(project, settings, config),
    openPoints: () => buildOpenPointsSection(project, settings, config),
    notes: () => buildNotesSection(project, settings, config),
    plan: () => buildPlanSection(project, settings, config),
    delayLog: () => buildDelaySection(project, settings, config.layout),
    risks: () => buildRisksSection(project),
  }
  return config.order.map((key) => {
    if (key.startsWith('block:')) {
      const block = config.blocks.find((b) => `block:${b.id}` === key)
      return block ? buildBlockSection(block) : ''
    }
    return config.sections[key as SectionKey] ? builders[key as SectionKey]() : ''
  }).join('')
}

// ─── standard layout ──────────────────────────────────────────────────────────

/** Linhas e etiquetas do cabeçalho, conforme os widgets ligados (iguais nos dois layouts). */
function headerParts(project: Project, settings: AppSettings, config: ReportConfig, opts: ReportOpts) {
  const w = config.header
  const meta: string[] = []
  const clients = opts.clientLabel ?? project.client
  if (w.client && clients) meta.push(esc(clients))
  if (w.leader && project.pm) meta.push(`${t('report.leaderLabel')}: ${esc(project.pm)}`)
  if (w.dev && project.devType) meta.push(`Dev: ${esc(t(`project.${project.devType}`))}${project.devIntegration ? ` (${esc(project.devIntegration)})` : ''}`)

  const chips: { text: string; status?: boolean }[] = []
  if (w.status) chips.push({ text: esc(t(`project.${project.status}`)), status: true })
  const dur = projectDurationDays(project, settings.holidays)
  if (w.duration && dur !== undefined) chips.push({ text: `${dur} ${t('report.workingDays')}` })
  const totalDelay = project.delayLog.reduce((sum, e) => sum + Math.max(0, e.days), 0)
  if (w.variance) chips.push({ text: totalDelay > 0 ? `+${totalDelay}d` : '0d' })
  const end = projectDateRange(project).end
  if (w.projectedEnd && end) chips.push({ text: `${t('report.projectedEnd')}: ${fmtDate(end, settings.dateFormat)}` })
  return { meta, chips }
}

function buildStandardHeader(project: Project, settings: AppSettings, config: ReportConfig, opts: ReportOpts): string {
  const { meta, chips } = headerParts(project, settings, config, opts)

  return `
    <div class="report-header">
      <div>
        <div class="report-logo">op<span>en</span></div>
        <div class="report-title">${esc(project.name)}</div>
        ${meta.length ? `<div class="report-meta">${meta.map((m) => `<span>${m}</span>`).join('')}</div>` : ''}
        ${chips.length ? `<div class="report-chips">${chips.map((c) => `<span class="report-chip${c.status ? ' report-chip-status' : ''}">${c.text}</span>`).join('')}</div>` : ''}
      </div>
      ${config.header.generatedDate ? `
      <div class="report-date-block">
        <div class="report-date-label">${t('report.title')}</div>
        <div class="report-date-val">${todayFormatted(settings.dateFormat)}</div>
      </div>` : ''}
    </div>
  `
}

function buildStandardFooter(project: Project, config: ReportConfig): string {
  return `
    <div class="report-footer">
      <span>${t('report.footer')}${config.header.leader && project.pm ? ` &nbsp;·&nbsp; ${t('report.leaderLabel')}: ${esc(project.pm)}` : ''}</span>
      ${config.header.generatedDate ? `<span>${nowFormatted()}</span>` : '<span></span>'}
    </div>
  `
}

function buildStandardHTML(project: Project, settings: AppSettings, config: ReportConfig, opts: ReportOpts): string {
  const lang = reportLang

  const body = `
    <div class="page">
      ${buildStandardHeader(project, settings, config, opts)}
      ${renderSections(project, settings, config)}
      ${buildStandardFooter(project, config)}
    </div>
  `

  return buildDocument(project, settings, lang, STANDARD_CSS, body)
}

// ─── ploomes layout ───────────────────────────────────────────────────────────

function buildPloomesHeader(project: Project, settings: AppSettings, config: ReportConfig, opts: ReportOpts): string {
  const { meta, chips } = headerParts(project, settings, config, opts)

  const DIAMOND_SVG = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M9 2L16 9L9 16L2 9Z" fill="#7443F6"/></svg>`

  return `
    <div class="ploomes-cover">
      <div class="ploomes-logo-row">
        ${DIAMOND_SVG}
        <span class="ploomes-logo-text">Ploomes</span>
      </div>
      <div class="ploomes-report-label">${t('report.title')}</div>
      <div class="ploomes-project-name">${esc(project.name)}</div>
      ${meta.length ? `<div class="ploomes-meta">${meta.map((m) => `<span>${m}</span>`).join('')}</div>` : ''}
      ${chips.length ? `<div class="ploomes-chips">${chips.map((c) => `<span class="${c.status ? 'ploomes-chip-status' : 'ploomes-chip'}">${c.text}</span>`).join('')}</div>` : ''}
      <div class="ploomes-cover-footer">
        <span>${config.header.generatedDate ? `${t('report.generatedOn')} ${todayFormatted(settings.dateFormat)}` : ''}</span>
        <span class="brand">open</span>
      </div>
    </div>
  `
}

function buildPloomesFooter(project: Project, config: ReportConfig): string {
  return `
    <div class="ploomes-footer">
      <span>${t('report.footer')}${config.header.leader && project.pm ? ` &nbsp;·&nbsp; ${t('report.leaderLabel')}: ${esc(project.pm)}` : ''}</span>
      ${config.header.generatedDate ? `<span>${nowFormatted()}</span>` : '<span></span>'}
    </div>
  `
}

function buildPloomesHTML(project: Project, settings: AppSettings, config: ReportConfig, opts: ReportOpts): string {
  const lang = reportLang

  const body = `
    ${buildPloomesHeader(project, settings, config, opts)}
    <div class="page ploomes-body">
      ${renderSections(project, settings, config)}
    </div>
    ${buildPloomesFooter(project, config)}
  `

  return buildDocument(project, settings, lang, STANDARD_CSS + PLOOMES_OVERRIDES, body)
}

// ─── document wrapper ─────────────────────────────────────────────────────────

function buildDocument(project: Project, settings: AppSettings, lang: string, css: string, body: string): string {
  // Título da aba/janela e do cartão de link: "<projeto> — Relatório de Status · <data>"
  const title = `${project.name} — ${t('report.title')} · ${todayFormatted(settings.dateFormat)}`
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width">
  <title>${esc(title)}</title>
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:type" content="website">
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500&family=Manrope:wght@500;600&family=Lora:ital,wght@1,600&display=swap" rel="stylesheet">
  <style>${css}</style>
</head>
<body>
${body}
</body>
</html>`
}

// ─── main export ──────────────────────────────────────────────────────────────

export function buildStatusReportHtml(
  project: Project,
  settings: AppSettings,
  config: ReportConfig,
  opts: ReportOpts = {},
): string {
  const cfg = normalizeReportConfig(config)
  const lang: ReportLang = cfg.lang ?? (project.language as ReportLang) ?? 'pt'
  const prevT = reportT, prevLang = reportLang
  reportT = i18n.getFixedT(lang) as unknown as typeof reportT
  reportLang = lang
  try {
    return cfg.layout === 'ploomes'
      ? buildPloomesHTML(project, settings, cfg, opts)
      : buildStandardHTML(project, settings, cfg, opts)
  } finally {
    reportT = prevT
    reportLang = prevLang
  }
}

export async function generateStatusReport(
  project: Project,
  settings: AppSettings,
  config: ReportConfig,
  opts: ReportOpts = {},
): Promise<void> {
  const html = buildStatusReportHtml(project, settings, config, opts)
  const blob = new Blob([html], { type: 'text/html' })
  const url  = URL.createObjectURL(blob)
  window.open(url, '_blank')
}
