import { ReactNode, useMemo } from 'react'
import { Badge } from '@/components/ui/Badge'
import { useTimeOffStore } from '@/stores/useTimeOffStore'
import type { TimeOffRequest } from '@/types/timeOff'
import { absenceSource, fmtDays, fmtSigned, isAbsenceKind, isPendingEdit, kindLabel, period14Dates, period14Text, requestWhen, soldText, STATUS_STYLE, usesCredits } from '@/utils/timeOff'
import { format, parseISO } from 'date-fns'
import { localTodayISO } from '@/utils/closeOut'
import { useTimeOffContext } from './useTimeOffContext'

export function Card({ title, extra, children }: { title: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className="oe-card p-5 mb-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3"><h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h2>{extra}</div>
      {children}
    </section>
  )
}
const localDay = (timestamp: string) => format(parseISO(timestamp), 'yyyy-MM-dd')
const Empty = ({ children }: { children: ReactNode }) => <p className="text-[13px]" style={{ color: 'var(--text-tertiary)' }}>{children}</p>
export const amountColor = (n: number) => (n > 0 ? 'var(--color-success-text)' : n < 0 ? 'var(--color-danger-text)' : 'var(--text-tertiary)')

/** Aviso de tarefas ainda sem decisão numa ausência aprovada. */
export function UndecidedBadge({ request }: { request: TimeOffRequest }) {
  const { undecidedOf } = useTimeOffContext()
  const n = request.status === 'approved' && request.endDate >= localTodayISO() ? undecidedOf(request).length : 0
  return n > 0 ? <Badge size="sm" variant="yellow">{n} {n === 1 ? 'tarefa' : 'tarefas'} sem decisão</Badge> : null
}

function RequestRow({ r, onOpen }: { r: TimeOffRequest; onOpen: (id: string) => void }) {
  const { day } = useTimeOffContext()
  return (
    <button onClick={() => onOpen(r.id)} className="w-[calc(100%+16px)] text-left flex items-center gap-3 py-2 px-2 -mx-2 rounded-[var(--radius-md)] hover:bg-[var(--surface-subtle)]">
      <span className="flex-1 min-w-0">
        <span className="block text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>{isPendingEdit(r) ? 'Alteração: ' : ''}{kindLabel(r)} <UndecidedBadge request={r} /></span>
        <span className="block text-[12px] truncate" style={{ color: 'var(--text-tertiary)' }}>{requestWhen(r, day)}{r.source === 'ploomes' ? ' · do Ploomes' : ''}{r.description ? ` · ${r.description}` : ''}</span>
      </span>
      {isAbsenceKind(r.kind) ? <span className="text-[12.5px] shrink-0 max-w-[45%] text-right" style={{ color: 'var(--text-secondary)' }}>{absenceSource(r)}</span>
        : usesCredits(r) && <span className="text-[13px] font-medium shrink-0" style={{ color: amountColor(r.amount) }}>{fmtSigned(r.amount)}</span>}
    </button>
  )
}

/** Painel de uma pessoa: o próprio ou o de um liderado. */
export function PersonPanel({ userId, onOpen }: { userId: string; onOpen: (id: string) => void }) {
  const { day, nameOf, adjustmentLabel } = useTimeOffContext()
  const { requests, ledger, balances, clt } = useTimeOffStore()
  const today = localTodayISO()
  const mine = useMemo(() => requests.filter((r) => r.userId === userId), [requests, userId])
  const asc = (a: TimeOffRequest, b: TimeOffRequest) => a.startDate.localeCompare(b.startDate)
  const pending = mine.filter((r) => r.status === 'pending').sort(asc)
  const absences = mine.filter((r) => r.status === 'approved' && isAbsenceKind(r.kind) && r.endDate >= today).sort(asc)
  const planned = mine.filter((r) => r.status === 'approved' && r.kind === 'extra' && r.endDate > today).sort(asc)
  const closed = mine.filter((r) => r.status === 'rejected' || r.status === 'cancelled' || (r.status === 'approved' && isAbsenceKind(r.kind) && !usesCredits(r) && r.endDate < today))
  const rows = ledger.filter((l) => l.userId === userId)
  const byId = useMemo(() => new Map(mine.map((r) => [r.id, r])), [mine])
  const b = balances[userId] ?? { available: 0, planned: 0, pending: 0 }

  const c = clt[userId]

  const stat = (label: string, value: string, hint: string, color?: string) => (
    <div className="oe-card p-5"><p className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>{label}</p>
      <p className="text-2xl font-bold my-0.5" style={{ color: color ?? 'var(--text-primary)' }}>{value}</p>
      <p className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>{hint}</p></div>
  )
  return (
    <div>
      <div className={`grid grid-cols-1 gap-4 mb-4 ${c ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'}`}>
        {stat('Créditos disponíveis', fmtDays(b.available), 'já podem ser usados', b.available < 0 ? 'var(--color-danger-text)' : undefined)}
        {stat('Previsto', b.planned ? fmtSigned(b.planned) : '0 dia', 'aprovado, entra quando a data chegar')}
        {stat('Em análise', b.pending ? fmtSigned(b.pending) : '0 dia', `${pending.length} ${pending.length === 1 ? 'pedido aguarda' : 'pedidos aguardam'} aprovação`)}
        {c && stat('Férias CLT', fmtDays(c.balance), `${c.expiresOn ? `vencem em ${day(c.expiresOn)} · ` : ''}peça ao DP, pelo Ploomes · lido em ${day(localDay(c.syncedAt))}`, c.balance < 0 ? 'var(--color-danger-text)' : undefined)}
      </div>
      {c?.soldDays !== undefined && (
        <Card title="Férias CLT neste ciclo" extra={c.expiresOn && <span className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>ciclo até {day(c.expiresOn)}</span>}>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-[13px]" data-testid="clt-cycle">
            {([['Dias vendidos', soldText(c), c.soldBefore ? `${fmtDays(c.soldBefore)} em ciclos anteriores` : ''], ['Período de 14 dias', period14Text(c, today), period14Dates(c, day)]] as const).map(([label, value, hint]) => (
              <div key={label}><dt style={{ color: 'var(--text-tertiary)' }}>{label}</dt>
                <dd style={{ color: 'var(--text-primary)' }}><span className="font-medium">{value}</span>{hint && <span style={{ color: 'var(--text-secondary)' }}> · {hint}</span>}</dd></div>
            ))}
          </dl>
        </Card>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-4">
        <Card title="Próximas ausências">{absences.length ? absences.map((r) => <RequestRow key={r.id} r={r} onOpen={onOpen} />) : <Empty>Nenhuma folga ou férias marcada.</Empty>}</Card>
        <Card title="Aguardando aprovação">{pending.length ? pending.map((r) => <RequestRow key={r.id} r={r} onOpen={onOpen} />) : <Empty>Nada em análise.</Empty>}</Card>
      </div>
      {planned.length > 0 && <Card title="Trabalho extra previsto">{planned.map((r) => <RequestRow key={r.id} r={r} onOpen={onOpen} />)}</Card>}
      <Card title="Extrato de créditos">
        {rows.length === 0 ? <Empty>Nenhum lançamento ainda.</Empty> : (
          <div className="oe-scroll-x -mx-2"><table className="w-full min-w-[680px] text-[13px]">
            <thead><tr style={{ color: 'var(--text-tertiary)' }}>{['Entra em', 'Lançamento', 'Quando', 'Lançado por', 'Créditos'].map((h, i) => <th key={h} className={`font-medium py-1.5 px-2 whitespace-nowrap ${i === 4 ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
              {rows.map((l) => {
                const r = byId.get(l.requestId)
                return (
                  <tr key={l.id} onClick={() => onOpen(l.requestId)} className="cursor-pointer hover:bg-[var(--surface-subtle)]">
                    <td className="py-2 px-2 whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>{day(l.effectiveDate)}{l.effectiveDate > today && <Badge size="sm" className="ml-1.5">previsto</Badge>}</td>
                    <td className="py-2 px-2 min-w-[200px] [overflow-wrap:anywhere]" style={{ color: 'var(--text-primary)' }}>{l.isReversal && 'Estorno: '}{!r ? '—' : r.kind === 'adjustment' ? adjustmentLabel(r) : kindLabel(r)}{r?.description && <span className="block text-[12px]" style={{ color: 'var(--text-tertiary)' }}>{r.description}</span>}</td>
                    <td className="py-2 px-2 min-w-[150px]" style={{ color: 'var(--text-secondary)' }}>{r && requestWhen(r, day)}</td>
                    <td className="py-2 px-2 min-w-[120px]" style={{ color: 'var(--text-secondary)' }}>{nameOf(l.createdBy)}</td>
                    <td className="py-2 px-2 text-right font-medium whitespace-nowrap" style={{ color: amountColor(l.amount) }}>{fmtSigned(l.amount)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table></div>
        )}
      </Card>
      {closed.length > 0 && (
        <Card title="Encerrados">
          {closed.map((r) => (
            <div key={r.id} className="flex items-center gap-4"><div className="flex-1 min-w-0"><RequestRow r={r} onOpen={onOpen} /></div><Badge size="sm" variant={STATUS_STYLE[r.status].variant}>{r.status === 'approved' ? 'Concluído' : r.status === 'cancelled' && requests.some((x) => x.replaces === r.id && x.status !== 'pending' && x.status !== 'rejected' && x.decidedAt) ? 'Alterado' : STATUS_STYLE[r.status].label}</Badge></div>
          ))}
        </Card>
      )}
    </div>
  )
}
