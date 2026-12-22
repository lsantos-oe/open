import { CSSProperties, KeyboardEvent, ReactNode, RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { addDays, addMonths, differenceInCalendarDays, eachDayOfInterval, endOfMonth, endOfWeek, format, getDay, isValid, parse, parseISO, startOfMonth, startOfWeek } from 'date-fns'
import { enUS, es, ptBR } from 'date-fns/locale'
import { useAppStore } from '@/store/useAppStore'
import { dayKind } from '@/utils/timeOffBulk'
import { endFromDuration, toISODate, workdayDuration } from '@/utils/businessDays'

/**
 * Seletor de datas do Open. Todas as datas entram e saem como 'yyyy-MM-dd' ('' = vazio).
 * - DateField: uma data.
 * - DateRangeField: início e fim num campo só; o primeiro clique marca o início e o segundo, o fim.
 * - DateEditPopover: o mesmo calendário preso a uma célula de tabela; só grava ao concluir.
 */

type Side = 'start' | 'end'
interface Range { start: string; end: string }

const CELL = 34
const LOCALES = { pt: ptBR, en: enUS, es } as const

function useDateLocale() {
  const { i18n } = useTranslation()
  return LOCALES[i18n.language.slice(0, 2) as keyof typeof LOCALES] ?? ptBR
}

// ─── texto digitado ──────────────────────────────────────────────────────────

function useDateText() {
  const us = useAppStore((s) => s.settings.dateFormat) === 'MM/DD/YYYY'
  return useMemo(() => ({
    show: (iso: string) => (iso ? format(parseISO(iso), us ? 'MM/dd/yyyy' : 'dd/MM/yyyy') : ''),
    /** Aceita 5/1, 05/01/27 e 05/01/2027. Sem o ano, vale a data mais próxima de hoje: em dezembro, 5/1 é janeiro que vem. */
    read: (text: string): string | null => {
      const m = text.trim().match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/)
      if (!m) return null
      const [d, mo] = us ? [m[2], m[1]] : [m[1], m[2]]
      const now = new Date()
      const at = (year: number) => parse(`${year}-${mo}-${d}`, 'yyyy-M-d', now)
      const gap = (date: Date) => Math.abs(differenceInCalendarDays(date, now))
      const date = m[3] ? at(Number(m[3]) + (m[3].length === 2 ? 2000 : 0))
        : [-1, 0, 1].map((n) => at(now.getFullYear() + n)).filter(isValid).sort((a, b) => gap(a) - gap(b))[0]
      return date && isValid(date) && date.getFullYear() >= 1900 ? toISODate(date) : null
    },
  }), [us])
}

interface DateTextProps {
  value: string
  /** Devolve false quando a data não serve (fora do limite, fim antes do início): o texto volta ao que era. */
  onCommit: (iso: string, complete: boolean) => boolean
  clearable: boolean
  inputRef?: RefObject<HTMLInputElement>
  onOpen: () => void
  onFocus?: () => void
  onArrowDown: () => void
  onEnter: () => void
  placeholder?: string
  ariaLabel?: string
  disabled?: boolean
  open: boolean
  className?: string
  style?: CSSProperties
}

function DateText({ value, onCommit, clearable, inputRef, onOpen, onFocus, onArrowDown, onEnter, placeholder, ariaLabel, disabled, open, className = '', style }: DateTextProps) {
  const { show, read } = useDateText()
  const [text, setTextState] = useState(show(value))
  // O texto mais novo, já no mesmo evento: ao completar a data o foco pula de campo antes de a tela redesenhar.
  const typed = useRef(text)
  const setText = (next: string) => { typed.current = next; setTextState(next) }
  const known = useRef(value)
  useLayoutEffect(() => { known.current = value; setText(show(value)) }, [value, show]) // eslint-disable-line react-hooks/exhaustive-deps
  // No celular o teclado cobriria o calendário: ali a data é escolhida só no toque.
  const [touch] = useState(() => window.matchMedia?.('(pointer: coarse)').matches ?? false)

  function type(raw: string) {
    const next = raw.replace(/\/{2,}/g, '/') // a barra já entra sozinha; quem também digita não a duplica
    const growing = next.length > text.length
    const masked = growing && /^(\d{2}|\d{2}\/\d{2})$/.test(next) ? `${next}/` : next
    setText(masked)
    if (masked.length === 10) {
      const iso = read(masked)
      if (iso) { known.current = iso; if (!onCommit(iso, true)) known.current = value }
    }
  }

  function settle() {
    const now = typed.current
    if (now === show(known.current)) return
    if (!now.trim()) { if (!clearable || !onCommit('', false)) setText(show(value)); return }
    const iso = read(now)
    if (!iso || !onCommit(iso, false)) setText(show(value))
    else setText(show(iso))
  }

  return (
    <input
      ref={inputRef} type="text" autoComplete="off" inputMode={touch ? 'none' : 'numeric'} maxLength={10}
      value={text} placeholder={placeholder} aria-label={ariaLabel} aria-haspopup="dialog" aria-expanded={open} disabled={disabled}
      onChange={(e) => { onOpen(); type(e.target.value) }}
      onFocus={(e) => { onFocus?.(); e.target.select() }}
      onClick={onOpen}
      onBlur={settle}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); onArrowDown() }
        if (e.key === 'Enter') { e.preventDefault(); settle(); onEnter() }
      }}
      className={`min-w-0 w-full bg-transparent outline-none text-[13px] tabular-nums text-[var(--text-primary)] placeholder-[var(--text-tertiary)] ${className}`}
      style={{ cursor: disabled ? 'default' : 'pointer', ...style }}
    />
  )
}

// ─── calendário ──────────────────────────────────────────────────────────────

interface PanelProps {
  value: Range
  side: Side
  range: boolean
  months: number
  /** Como o período fica se a pessoa clicar neste dia; também desenha a prévia ao passar o mouse. */
  next: (iso: string) => Range
  onPick: (iso: string) => void
  min?: string
  max?: string
  focusGrid: number
  footer?: ReactNode
}

function CalendarPanel({ value, side, range, months, next, onPick, min, max, focusGrid, footer }: PanelProps) {
  const { t } = useTranslation()
  const locale = useDateLocale()
  const { holidays, holidayNames, workdays } = useAppStore((s) => s.settings)
  const holidaySet = useMemo(() => new Set(holidays), [holidays])
  const today = toISODate(new Date())
  const anchor = (range ? value[side] || value.start || value.end : value.start) || (min && min > today ? min : today)
  const [view, setView] = useState(() => {
    const first = startOfMonth(parseISO(value.start || anchor))
    const target = startOfMonth(parseISO(anchor))
    return target > addMonths(first, months - 1) ? addMonths(target, 1 - months) : first
  })
  const [hover, setHover] = useState('')
  const [cursor, setCursor] = useState('')
  const root = useRef<HTMLDivElement>(null)

  const reveal = (iso: string) => setView((v) => {
    const m = startOfMonth(parseISO(iso))
    return m < v ? m : m > addMonths(v, months - 1) ? addMonths(m, 1 - months) : v
  })
  // Data digitada ou calculada fora dos meses à vista: o calendário vai até ela.
  useEffect(() => { if (value.start) reveal(value.start) }, [value.start]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (value.end) reveal(value.end) }, [value.end]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (focusGrid) { setCursor(anchor); reveal(anchor) } }, [focusGrid]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (cursor) root.current?.querySelector<HTMLElement>(`[data-date="${cursor}"]`)?.focus({ preventScroll: true }) }, [cursor, view])

  const off = (iso: string) => (!!min && iso < min) || (!!max && iso > max)
  const shown = hover && !off(hover) ? next(hover) : value
  const from = shown.start || shown.end
  const to = range ? shown.end || shown.start : from

  function onKeyDown(e: KeyboardEvent) {
    const iso = (e.target as HTMLElement).dataset.date
    if (!iso) return
    const d = parseISO(iso)
    const moves: Record<string, () => Date> = {
      ArrowLeft: () => addDays(d, -1), ArrowRight: () => addDays(d, 1), ArrowUp: () => addDays(d, -7), ArrowDown: () => addDays(d, 7),
      Home: () => startOfWeek(d), End: () => endOfWeek(d), PageUp: () => addMonths(d, e.shiftKey ? -12 : -1), PageDown: () => addMonths(d, e.shiftKey ? 12 : 1),
    }
    const target = moves[e.key]?.()
    if (!target) return
    e.preventDefault()
    const to = toISODate(target)
    reveal(to); setCursor(to); setHover(to)
  }

  const summary = (() => {
    if (!range || !shown.start || !shown.end || shown.end < shown.start) return null
    const total = differenceInCalendarDays(parseISO(shown.end), parseISO(shown.start)) + 1
    if (total > 1500) return null
    const days = eachDayOfInterval({ start: parseISO(shown.start), end: parseISO(shown.end) }).map(toISODate)
    const work = days.filter((d) => dayKind(d, holidays, workdays) === 'weekday').length
    const off = days.filter((d) => holidaySet.has(d)).length
    return [t('datePicker.workdays', { count: work }), t('datePicker.calendarDays', { count: total }), off ? t('datePicker.holidays', { count: off }) : ''].filter(Boolean).join(' · ')
  })()

  const nav = (label: string, step: number, path: string) => (
    <button type="button" tabIndex={-1} aria-label={label} title={label} onClick={() => setView((v) => addMonths(v, step))}
      className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-[var(--surface-subtle)]" style={{ color: 'var(--text-secondary)' }}>
      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.25} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d={path} /></svg>
    </button>
  )

  return (
    <div ref={root} onKeyDown={onKeyDown} onMouseLeave={() => setHover('')}>
      <div className="relative flex gap-6">
        <div className="absolute left-0 top-0 flex">{nav(t('datePicker.prevYear'), -12, 'M18 6l-6 6 6 6M11 6l-6 6 6 6')}{nav(t('datePicker.prevMonth'), -1, 'M15 6l-6 6 6 6')}</div>
        <div className="absolute right-0 top-0 flex">{nav(t('datePicker.nextMonth'), 1, 'M9 6l6 6-6 6')}{nav(t('datePicker.nextYear'), 12, 'M6 6l6 6-6 6M13 6l6 6-6 6')}</div>
        {Array.from({ length: months }, (_, i) => addMonths(view, i)).map((month) => (
          <div key={toISODate(month)} style={{ width: CELL * 7 }}>
            <p className="text-center text-[13px] font-semibold" aria-live="polite" style={{ height: 28, lineHeight: '28px', color: 'var(--text-primary)' }}>
              {format(month, 'LLLL yyyy', { locale }).replace(/^./, (c) => c.toUpperCase())}
            </p>
            <div className="grid grid-cols-7 mt-1" style={{ gridTemplateRows: `22px repeat(6, ${CELL}px)` }}>
              {Array.from({ length: 7 }, (_, d) => (
                <span key={d} className="text-center text-[11.5px]" style={{ color: 'var(--text-tertiary)' }}>{locale.localize.day(d as 0, { width: 'narrow' })}</span>
              ))}
              {Array.from({ length: getDay(month) }, (_, d) => <span key={`b${d}`} />)}
              {eachDayOfInterval({ start: month, end: endOfMonth(month) }).map((date) => {
                const iso = toISODate(date)
                const isStart = iso === from
                const isEnd = iso === to
                const edge = !!from && (isStart || isEnd)
                const inside = range && !!from && iso >= from && iso <= to && from !== to
                const holiday = holidaySet.has(iso)
                const rest = dayKind(iso, holidays, workdays) !== 'weekday'
                const disabled = off(iso)
                const name = holiday ? holidayNames?.[iso] ?? t('datePicker.holiday') : ''
                return (
                  <div key={iso} style={{
                    background: inside ? 'color-mix(in srgb, var(--oe-primary) 14%, transparent)' : undefined,
                    borderRadius: `${isStart || date.getDay() === 0 ? 99 : 0}px ${isEnd || date.getDay() === 6 ? 99 : 0}px ${isEnd || date.getDay() === 6 ? 99 : 0}px ${isStart || date.getDay() === 0 ? 99 : 0}px`,
                    margin: '1px 0',
                  }}>
                    <button
                      type="button" data-date={iso} disabled={disabled} tabIndex={iso === (cursor || anchor) ? 0 : -1}
                      aria-pressed={iso === value.start || (range && iso === value.end)} aria-current={iso === today ? 'date' : undefined}
                      aria-label={format(date, 'PPPP', { locale }) + (name ? `, ${name}` : '')} title={name || undefined}
                      onMouseEnter={() => setHover(iso)}
                      onClick={() => { setHover(''); onPick(iso) }}
                      className={`relative block mx-auto rounded-full text-[13px] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-[var(--text-tertiary)] ${edge || disabled ? '' : 'hover:bg-[var(--surface-subtle)]'}`}
                      style={{
                        width: CELL - 2, height: CELL - 2,
                        background: edge ? 'var(--oe-primary)' : undefined,
                        color: edge ? '#fff' : disabled ? 'var(--text-disabled)' : rest ? 'var(--text-tertiary)' : 'var(--text-primary)',
                        fontWeight: edge || iso === today ? 600 : 400,
                        boxShadow: iso === today && !edge ? 'inset 0 0 0 1px var(--border-strong)' : undefined,
                        cursor: disabled ? 'default' : 'pointer',
                      }}
                    >
                      {date.getDate()}
                      {holiday && <span className="absolute left-1/2 -translate-x-1/2 rounded-full" style={{ bottom: 4, width: 4, height: 4, background: edge ? '#fff' : 'var(--oe-primary)' }} />}
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3 pt-2 mt-1 text-[12px]" style={{ borderTop: '1px solid var(--border-soft)', minHeight: 34, color: 'var(--text-tertiary)' }}>
        <span className="flex-1" data-testid="date-summary">{summary ?? (range ? t(side === 'start' ? 'datePicker.pickStart' : 'datePicker.pickEnd') : '')}</span>
        <button type="button" tabIndex={-1} className="font-medium" style={{ color: 'var(--text-secondary)' }} onClick={() => setView(startOfMonth(new Date()))}>{t('datePicker.today')}</button>
        {footer}
      </div>
    </div>
  )
}

// ─── popover ─────────────────────────────────────────────────────────────────

function DatePopover({ anchorRef, label, onDismiss, onEscape, children }: { anchorRef: RefObject<HTMLElement>; label: string; onDismiss: () => void; onEscape: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<CSSProperties>({ top: 0, left: 0, opacity: 0 })
  const dismiss = useRef(onDismiss)
  dismiss.current = onDismiss

  useLayoutEffect(() => {
    function place() {
      if (!anchorRef.current || !ref.current) return
      const a = anchorRef.current.getBoundingClientRect()
      const { offsetWidth: w, offsetHeight: h } = ref.current
      const below = a.bottom + 4
      const top = below + h <= window.innerHeight - 8 ? below : a.top - 4 - h >= 8 ? a.top - 4 - h : Math.max(8, window.innerHeight - h - 8)
      setPos({ opacity: 1, top, left: Math.max(8, Math.min(a.left, window.innerWidth - w - 8)) })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
  }, [anchorRef])

  useEffect(() => {
    function down(e: MouseEvent) {
      const target = e.target as Node
      if (!ref.current?.contains(target) && !anchorRef.current?.contains(target)) dismiss.current()
    }
    document.addEventListener('mousedown', down, true)
    return () => document.removeEventListener('mousedown', down, true)
  }, [anchorRef])

  // Os eventos não sobem para a linha, o modal ou o arrastar que estão por trás (o React os repassa pelo portal).
  return createPortal(
    <div
      ref={ref} role="dialog" aria-label={label} data-oe-nested-popover="date"
      onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}
      // Mantém o foco no campo enquanto a pessoa clica nos dias.
      onMouseDown={(e) => { e.stopPropagation(); if (!(e.target as HTMLElement).closest('input')) e.preventDefault() }}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') onEscape() }}
      style={{
        position: 'fixed', ...pos, zIndex: 2000, padding: 14, maxWidth: 'calc(100vw - 16px)', maxHeight: 'calc(100vh - 16px)', overflow: 'auto',
        background: 'var(--surface-card)', border: '1px solid var(--border-default)', borderRadius: 'var(--radius-lg)', boxShadow: 'var(--shadow-lg)',
      }}
    >
      {children}
    </div>,
    document.body,
  )
}

function CalendarIcon() {
  return (
    <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} style={{ color: 'var(--text-tertiary)' }} aria-hidden="true">
      <rect x="4" y="5" width="16" height="15" rx="2.5" /><path strokeLinecap="round" d="M4 10h16M8.5 3v4M15.5 3v4" />
    </svg>
  )
}

const shell = 'flex w-full items-center gap-2 border border-transparent bg-[var(--surface-subtle)] px-4 py-2 focus-within:border-[var(--text-tertiary)] transition-colors'

const linkButton = 'font-medium'

/** Fecha quando o foco sai pelo teclado (Tab) do campo e do calendário. */
const leaves = (e: React.FocusEvent, wrap: HTMLElement | null) => {
  const to = e.relatedTarget as HTMLElement | null
  return !!to && !wrap?.contains(to) && !to.closest('[data-oe-nested-popover="date"]')
}

// ─── uma data ────────────────────────────────────────────────────────────────

interface DateFieldProps {
  value: string
  onChange: (iso: string) => void
  min?: string
  max?: string
  disabled?: boolean
  /** Já abre com o calendário à mostra (ex.: janela que só pede uma data). */
  autoFocus?: boolean
  clearable?: boolean
  className?: string
  style?: CSSProperties
  'aria-label'?: string
}

export function DateField({ value, onChange, min, max, disabled, autoFocus, clearable = true, className = '', style, 'aria-label': ariaLabel }: DateFieldProps) {
  const { t } = useTranslation()
  const wrap = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [focusGrid, setFocusGrid] = useState(0)
  useEffect(() => { if (autoFocus) { input.current?.focus(); setOpen(true) } }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const show = () => { if (!disabled) { if (!open) setFocusGrid(0); setOpen(true) } }
  const close = () => { setOpen(false); setFocusGrid(0) }
  const commit = (iso: string) => {
    if (iso && ((min && iso < min) || (max && iso > max))) return false
    if (iso !== value) onChange(iso)
    return true
  }

  return (
    <div ref={wrap} className={`${shell} ${className}`} style={{ borderRadius: 'var(--radius-pill)', opacity: disabled ? 0.7 : undefined, ...style }}
      onBlur={(e) => { if (leaves(e, wrap.current)) close() }}
      onKeyDown={(e) => { if (open && e.key === 'Escape') { e.stopPropagation(); close() } }}>
      <DateText value={value} onCommit={commit} clearable={clearable} inputRef={input} open={open} disabled={disabled}
        placeholder={t('datePicker.placeholder')} ariaLabel={ariaLabel} onOpen={show} onArrowDown={() => { show(); setFocusGrid((n) => n + 1) }} onEnter={close} />
      <span onClick={() => { input.current?.focus(); show() }} style={{ cursor: disabled ? 'default' : 'pointer' }}><CalendarIcon /></span>
      {open && (
        <DatePopover anchorRef={wrap} label={ariaLabel ?? t('datePicker.title')} onDismiss={close} onEscape={() => { close(); input.current?.focus() }}>
          <CalendarPanel range={false} months={1} side="start" value={{ start: value, end: '' }} next={(iso) => ({ start: iso, end: '' })} min={min} max={max} focusGrid={focusGrid}
            onPick={(iso) => { commit(iso); close(); input.current?.focus() }}
            footer={clearable && value ? <button type="button" tabIndex={-1} className={linkButton} style={{ color: 'var(--text-secondary)' }} onClick={() => { onChange(''); close() }}>{t('datePicker.clear')}</button> : undefined} />
        </DatePopover>
      )}
    </div>
  )
}

// ─── início e fim ────────────────────────────────────────────────────────────

/** Regra única do período: o que muda quando um dia é escolhido como início ou como fim. */
function useRange(value: Range, side: Side, keepDuration: boolean) {
  const holidays = useAppStore((s) => s.settings.holidays)
  const withStart = (iso: string): Range => ({
    start: iso,
    end: keepDuration && value.start && value.end && value.end >= value.start
      ? endFromDuration(iso, workdayDuration(value.start, value.end, holidays), holidays)
      : value.end && value.end < iso ? '' : value.end,
  })
  // Fim antes do início: a pessoa está recomeçando o período por ali.
  const next = (iso: string): Range => (side === 'start' ? withStart(iso) : value.start && iso < value.start ? { start: iso, end: '' } : { start: value.start, end: iso })
  return { withStart, next }
}

const monthsFor = () => (window.innerWidth >= 600 ? 2 : 1)

interface DateRangeFieldProps {
  start: string
  end: string
  onChange: (start: string, end: string) => void
  startLabel: string
  endLabel: string
  /** Mudar o início leva o fim junto, com a mesma duração em dias úteis (tarefas do plano). */
  keepDuration?: boolean
  clearable?: boolean
  disabled?: boolean
  invalid?: boolean
  className?: string
}

export function DateRangeField({ start, end, onChange, startLabel, endLabel, keepDuration = false, clearable = true, disabled, invalid, className = '' }: DateRangeFieldProps) {
  const { t } = useTranslation()
  const wrap = useRef<HTMLDivElement>(null)
  const inputs = { start: useRef<HTMLInputElement>(null), end: useRef<HTMLInputElement>(null) }
  const [open, setOpen] = useState(false)
  const [side, setSide] = useState<Side>('start')
  const [focusGrid, setFocusGrid] = useState(0)
  const { withStart, next } = useRange({ start, end }, side, keepDuration)

  const show = () => { if (!disabled) { if (!open) setFocusGrid(0); setOpen(true) } }
  const close = () => { setOpen(false); setFocusGrid(0) }
  const go = (to: Side) => { setSide(to); if (!document.activeElement?.closest('[data-date]')) inputs[to].current?.focus() }

  function pick(iso: string) {
    const r = next(iso)
    onChange(r.start, r.end)
    if (side === 'end' && r.end) { close(); inputs.end.current?.focus() } else go('end')
  }
  function commit(which: Side, iso: string, complete: boolean) {
    if (which === 'end') {
      if (iso && start && iso < start) return false
      onChange(start, iso)
    } else {
      const r = iso ? withStart(iso) : { start: '', end }
      onChange(r.start, r.end)
      if (complete) go('end')
    }
    return true
  }
  const text = (which: Side, label: string) => (
    <DateText value={which === 'start' ? start : end} onCommit={(iso, complete) => commit(which, iso, complete)} clearable={clearable} inputRef={inputs[which]} open={open} disabled={disabled}
      placeholder={label} ariaLabel={label} onOpen={show} onFocus={() => setSide(which)} onArrowDown={() => { show(); setFocusGrid((n) => n + 1) }}
      onEnter={() => (which === 'start' ? go('end') : close())}
      className="py-[1px]" style={open && side === which ? { boxShadow: '0 1.5px 0 var(--oe-primary)' } : undefined} />
  )

  return (
    <div ref={wrap} className={`${shell} ${className}`} style={{ borderRadius: 'var(--radius-pill)', opacity: disabled ? 0.7 : undefined, borderColor: invalid ? 'var(--color-danger-text)' : undefined }}
      onBlur={(e) => { if (leaves(e, wrap.current)) close() }}
      onKeyDown={(e) => { if (open && e.key === 'Escape') { e.stopPropagation(); close() } }}>
      {text('start', startLabel)}
      <span aria-hidden="true" style={{ color: 'var(--text-tertiary)' }}>→</span>
      {text('end', endLabel)}
      <span onClick={() => { inputs.start.current?.focus(); show() }} style={{ cursor: disabled ? 'default' : 'pointer' }}><CalendarIcon /></span>
      {open && (
        <DatePopover anchorRef={wrap} label={`${startLabel} → ${endLabel}`} onDismiss={close} onEscape={() => { close(); inputs[side].current?.focus() }}>
          <CalendarPanel range months={monthsFor()} side={side} value={{ start, end }} next={next} onPick={pick} focusGrid={focusGrid}
            footer={clearable && (start || end) ? <button type="button" tabIndex={-1} className={linkButton} style={{ color: 'var(--text-secondary)' }} onClick={() => { onChange('', ''); go('start') }}>{t('datePicker.clear')}</button> : undefined} />
        </DatePopover>
      )}
    </div>
  )
}

// ─── edição em célula de tabela ──────────────────────────────────────────────

interface DateEditPopoverProps {
  anchorRef: RefObject<HTMLElement>
  /** Sem `range`, edita só `start`. */
  range?: boolean
  start: string
  end?: string
  side?: Side
  startLabel?: string
  endLabel?: string
  keepDuration?: boolean
  /** Chamado uma vez, ao concluir ou clicar fora. Esc desiste. */
  onCommit: (start: string, end: string) => void
  onClose: () => void
}

export function DateEditPopover({ anchorRef, range = false, start, end = '', side: initialSide = 'start', startLabel, endLabel, keepDuration = false, onCommit, onClose }: DateEditPopoverProps) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<Range>({ start, end })
  const [side, setSide] = useState<Side>(initialSide)
  const [focusGrid, setFocusGrid] = useState(0)
  const inputs = { start: useRef<HTMLInputElement>(null), end: useRef<HTMLInputElement>(null) }
  const latest = useRef(draft)
  const { withStart, next } = useRange(draft, side, keepDuration)
  useEffect(() => { inputs[initialSide].current?.focus({ preventScroll: true }) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const change = (r: Range) => { latest.current = r; setDraft(r) }
  const finish = () => {
    // Texto digitado pela metade (ex.: 5/1) é lido quando o campo perde o foco.
    ;(document.activeElement as HTMLElement | null)?.closest('[data-oe-nested-popover="date"]') && (document.activeElement as HTMLElement).blur()
    const r = latest.current
    if (r.start !== start || r.end !== end) onCommit(r.start, r.end)
    onClose()
  }
  const go = (to: Side) => { setSide(to); if (!document.activeElement?.closest('[data-date]')) inputs[to].current?.focus() }

  function pick(iso: string) {
    const r = range ? next(iso) : { start: iso, end: '' }
    change(r)
    if (!range || (side === 'end' && r.end)) finish()
    else go('end')
  }
  function commit(which: Side, iso: string, complete: boolean) {
    if (which === 'end') {
      if (draft.start && iso < draft.start) return false
      change({ start: draft.start, end: iso })
    } else {
      change(range ? withStart(iso) : { start: iso, end: '' })
      if (range && complete) go('end')
    }
    return true
  }
  const text = (which: Side, label?: string) => (
    <DateText value={draft[which]} onCommit={(iso, complete) => commit(which, iso, complete)} clearable={false} inputRef={inputs[which]} open
      placeholder={label ?? t('datePicker.placeholder')} ariaLabel={label ?? t('datePicker.title')} onOpen={() => {}} onFocus={() => setSide(which)} onArrowDown={() => setFocusGrid((n) => n + 1)}
      onEnter={() => (range && which === 'start' ? go('end') : finish())}
      className="py-[1px]" style={range && side === which ? { boxShadow: '0 1.5px 0 var(--oe-primary)' } : undefined} />
  )

  return (
    <DatePopover anchorRef={anchorRef} label={range ? `${startLabel} → ${endLabel}` : startLabel ?? t('datePicker.title')} onDismiss={finish} onEscape={onClose}>
      <div className={`${shell} mb-3`} style={{ borderRadius: 'var(--radius-pill)', maxWidth: 260 }}>
        {text('start', startLabel)}
        {range && <><span aria-hidden="true" style={{ color: 'var(--text-tertiary)' }}>→</span>{text('end', endLabel)}</>}
      </div>
      <CalendarPanel range={range} months={range ? monthsFor() : 1} side={side} value={draft} next={range ? next : (iso) => ({ start: iso, end: '' })} onPick={pick} focusGrid={focusGrid}
        footer={<button type="button" className="font-semibold" style={{ color: 'var(--oe-primary)' }} onClick={finish}>{t('datePicker.apply')}</button>} />
    </DatePopover>
  )
}
