import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { TimeOffBalance, TimeOffClt } from '@/types/timeOff'
import { localTodayISO } from '@/utils/closeOut'
import { fmtDays, fmtSigned, period14Dates, period14Text, soldText } from '@/utils/timeOff'
import type { FormatDay } from '@/utils/timeOff'

const WIDTH = 250
const signed = (n: number) => fmtSigned(n).replace(/ dias?$/, '')

/** Total disponível (créditos + férias CLT). A composição aparece ao passar o mouse ou focar. */
export function AvailableDays({ balance: b, clt, day }: { balance: Pick<TimeOffBalance, 'available' | 'planned' | 'pending'>; clt?: TimeOffClt; day: FormatDay }) {
  const [at, setAt] = useState<DOMRect | null>(null)
  const notes = [b.planned && `${signed(b.planned)} previsto`, b.pending && `${signed(b.pending)} em análise`].filter(Boolean)
  const line = (label: string, value: string, opts: { strong?: boolean; danger?: boolean; hint?: string } = {}) => (
    <div className="flex justify-between gap-4 py-0.5">
      <span style={{ color: 'var(--text-secondary)' }}>{label}{opts.hint && <span className="block text-[11.5px]" style={{ color: 'var(--text-tertiary)' }}>{opts.hint}</span>}</span>
      <span className={`whitespace-nowrap ${opts.strong ? 'font-semibold' : ''}`} style={{ color: opts.danger ? 'var(--color-danger-text)' : 'var(--text-primary)' }}>{value}</span>
    </div>
  )
  const below = !!at && at.bottom + 280 < window.innerHeight
  return (
    <span tabIndex={0} className="inline-block cursor-help rounded outline-offset-2" data-testid="available"
      onMouseEnter={(e) => setAt(e.currentTarget.getBoundingClientRect())} onMouseLeave={() => setAt(null)}
      onFocus={(e) => setAt(e.currentTarget.getBoundingClientRect())} onBlur={() => setAt(null)}>
      <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{fmtDays(b.available + (clt?.balance ?? 0))}</span>
      {b.available < 0 && <span className="block text-[12px]" style={{ color: 'var(--color-danger-text)' }}>{fmtSigned(b.available)} em créditos</span>}
      {notes.length > 0 && <span className="block text-[12px]" style={{ color: 'var(--text-tertiary)' }}>{notes.map((n, i) => <span key={i}>{i > 0 && ' · '}<span className="whitespace-nowrap">{n}</span></span>)}</span>}
      {at && createPortal(
        <div role="tooltip" className="fixed z-50 p-3 text-[12.5px] text-left pointer-events-none"
          style={{ width: WIDTH, left: Math.max(8, Math.min(at.left, window.innerWidth - WIDTH - 8)), ...(below ? { top: at.bottom + 6 } : { bottom: window.innerHeight - at.top + 6 }),
            background: 'var(--surface-card)', border: '1px solid var(--border-default)', borderRadius: 'var(--radius-lg)', boxShadow: '0 8px 24px rgba(0,0,0,.14)' }}>
          {line('Créditos', fmtDays(b.available), { danger: b.available < 0 })}
          {line('Férias CLT', clt ? fmtDays(clt.balance) : 'sem saldo', { danger: !!clt && clt.balance < 0, hint: clt?.expiresOn ? `vencem em ${day(clt.expiresOn)}` : undefined })}
          <div className="border-t mt-1 pt-1" style={{ borderColor: 'var(--border-default)' }}>{line('Disponível', fmtDays(b.available + (clt?.balance ?? 0)), { strong: true })}</div>
          {clt?.soldDays !== undefined && <div className="border-t mt-1 pt-1" style={{ borderColor: 'var(--border-default)' }}>
            {line('Dias vendidos', soldText(clt), { hint: clt.soldBefore ? `${fmtDays(clt.soldBefore)} em ciclos anteriores` : 'neste ciclo de férias' })}
            {line('Período de 14 dias', period14Text(clt, localTodayISO()), { hint: period14Dates(clt, day) || 'neste ciclo de férias' })}
          </div>}
          {b.planned !== 0 && line('Previsto', fmtSigned(b.planned), { hint: 'aprovado, ainda não entrou' })}
          {b.pending !== 0 && line('Em análise', fmtSigned(b.pending))}
        </div>, document.body)}
    </span>
  )
}
