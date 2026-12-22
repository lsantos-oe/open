import { useState } from 'react'
import { addMonths, eachDayOfInterval, endOfMonth, format, getDay, startOfMonth } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { useAppStore } from '@/store/useAppStore'
import { useTimeOffStore } from '@/stores/useTimeOffStore'
import { Button } from '@/components/ui/Button'
import { isAbsenceKind, kindLabel, periodsText } from '@/utils/timeOff'
import { localTodayISO } from '@/utils/closeOut'
import { Card } from './PersonPanel'

const COLOR = { absence: 'var(--oe-primary)', clt: 'var(--text-secondary)', extra: 'var(--color-success-text)' }
const HOLIDAY_BG = 'var(--badge-amber-bg)'
const WEEK = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']

/** Pessoas nas linhas, dias do mês nas colunas. Pedidos em análise aparecem claros. */
export function TeamCalendar({ people, onOpen }: { people: { id: string; name: string }[]; onOpen: (id: string) => void }) {
  const requests = useTimeOffStore((s) => s.requests)
  const holidays = useAppStore((s) => s.settings.holidays)
  const holidayNames = useAppStore((s) => s.settings.holidayNames)
  const workdays = useAppStore((s) => s.settings.workdays)
  const [month, setMonth] = useState(() => startOfMonth(new Date()))
  const today = localTodayISO()
  const days = eachDayOfInterval({ start: month, end: endOfMonth(month) }).map((d) => {
    const iso = format(d, 'yyyy-MM-dd'); const w = getDay(d)
    return { iso, n: d.getDate(), w, off: w === 0 || (w === 6 && workdays !== 'mon-sat') || holidays.includes(iso), holiday: holidays.includes(iso) ? holidayNames[iso] ?? 'Feriado' : undefined }
  })
  const [first, last] = [days[0].iso, days[days.length - 1].iso]
  const live = requests.filter((r) => (r.status === 'approved' || r.status === 'pending') && r.kind !== 'adjustment' && r.startDate <= last && r.endDate >= first)

  return (
    <Card title="Calendário da equipe" extra={
      <div className="flex flex-wrap items-center gap-1">
        <Button size="sm" variant="ghost" onClick={() => setMonth(addMonths(month, -1))} aria-label="Mês anterior">‹</Button>
        <span className="text-[13px] font-medium min-w-0 sm:w-36 text-center" style={{ color: 'var(--text-primary)' }}>{format(month, "MMMM 'de' yyyy", { locale: ptBR })}</span>
        <Button size="sm" variant="ghost" onClick={() => setMonth(addMonths(month, 1))} aria-label="Próximo mês">›</Button>
      </div>}>
      <div className="oe-scroll-x">
        <table className="w-full text-[11.5px]" style={{ borderCollapse: 'separate', borderSpacing: 1, minWidth: 820 }}>
          <thead><tr>
            <th className="sticky left-0" style={{ background: 'var(--surface-card)' }} />
            {days.map((d) => <th key={d.iso} title={d.holiday} className="font-medium text-center" style={{ width: 22, borderRadius: 4, background: d.holiday ? HOLIDAY_BG : undefined, color: d.iso === today ? 'var(--oe-primary)' : d.holiday ? 'var(--color-warning-text)' : 'var(--text-tertiary)' }}><span className="block" style={{ opacity: 0.7 }}>{WEEK[d.w]}</span>{d.n}</th>)}
          </tr></thead>
          <tbody>
            {people.map((p) => {
              const own = live.filter((r) => r.userId === p.id).sort((a, b) => Number(a.status === 'pending') - Number(b.status === 'pending')) // aprovado por cima
              return (
                <tr key={p.id}>
                  <td className="sticky left-0 pr-2 truncate text-[12.5px]" style={{ maxWidth: 130, background: 'var(--surface-card)', color: 'var(--text-primary)' }} title={p.name}>{p.name}</td>
                  {days.map((d) => {
                    const hits = own.filter((r) => r.startDate <= d.iso && r.endDate >= d.iso && (r.kind === 'extra' || r.kind === 'clt_vacation' || !d.off))
                    const r = hits.find((x) => isAbsenceKind(x.kind)) ?? hits[0]
                    const bg = d.holiday ? HOLIDAY_BG : d.off ? 'var(--badge-gray-bg)' : 'var(--surface-subtle)'
                    if (!r) return <td key={d.iso} style={{ height: 24, background: bg, borderRadius: 4 }} title={d.holiday} />
                    const color = r.kind === 'extra' ? COLOR.extra : r.kind === 'clt_vacation' ? COLOR.clt : COLOR.absence
                    const label = hits.map((x) => `${kindLabel(x)}${x.kind === 'day_off' || x.kind === 'extra' ? `, ${periodsText(x.periods)}` : ''}${x.status === 'pending' ? ' (em análise)' : ''}`).join('; ')
                    const half = r.kind === 'day_off' && new Set(hits.filter((x) => x.kind === 'day_off').flatMap((x) => x.periods)).size === 1
                    return (
                      <td key={d.iso} style={{ padding: 0, height: 24, background: bg, borderRadius: 4, overflow: 'hidden' }}>
                        <button onClick={() => onOpen(r.id)} title={label} aria-label={`${p.name}, dia ${d.n}: ${label}`} className="block w-full"
                          style={{ height: half ? 12 : 24, marginTop: half && r.periods[0] === 'afternoon' ? 12 : 0, marginBottom: half && r.periods[0] === 'morning' ? 12 : 0, background: color, opacity: r.status === 'pending' ? 0.35 : 0.85, borderRadius: 4 }} />
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="flex gap-4 flex-wrap mt-3 text-[12px]" style={{ color: 'var(--text-tertiary)' }}>
        {([['Folga, DayOff ou férias com créditos', COLOR.absence], ['Férias CLT', COLOR.clt], ['Trabalho extra', COLOR.extra]] as const).map(([l, c]) => <span key={l} className="flex items-center gap-1.5"><span style={{ width: 10, height: 10, borderRadius: 3, background: c }} />{l}</span>)}
        <span className="flex items-center gap-1.5"><span style={{ width: 10, height: 10, borderRadius: 3, background: HOLIDAY_BG }} />Feriado</span>
        <span>Mais claro: em análise</span>
      </div>
      {days.some((d) => d.holiday) && <p className="mt-2 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
        {days.filter((d) => d.holiday).map((d) => `${d.n}: ${d.holiday}`).join(' · ')}
      </p>}
    </Card>
  )
}
