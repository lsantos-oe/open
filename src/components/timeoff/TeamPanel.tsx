import { Fragment, useState } from 'react'
import { useTimeOffStore } from '@/stores/useTimeOffStore'
import { useToastStore } from '@/stores/useToastStore'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { AvatarStack } from '@/components/ui/AvatarStack'
import { Input } from '@/components/ui/Input'
import { SearchInput } from '@/components/ui/SearchInput'
import { EmptyState } from '@/components/ui/EmptyState'
import type { TimeOffRequest } from '@/types/timeOff'
import { fmtDays, fmtSigned, isAbsenceKind, kindLabel, requestWhen, usesCredits } from '@/utils/timeOff'
import { localTodayISO } from '@/utils/closeOut'
import { parseDays } from '@/utils/timeOffBulk'
import { amountColor, Card } from './PersonPanel'
import { TeamCalendar } from './TeamCalendar'
import { useTimeOffContext } from './useTimeOffContext'

interface Props { people: { id: string; name: string }[]; onOpen: (requestId: string) => void; onPerson: (userId: string) => void }

export function TeamPanel({ people, onOpen, onPerson }: Props) {
  const { directory, me, day, nameOf, canApprove, conflictsOf, undecidedOf } = useTimeOffContext()
  const { requests, balances, clt, decide, submit } = useTimeOffStore()
  const [credit, setCredit] = useState<Record<string, { days: string; reason: string }>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const today = localTodayISO()
  // o que está em análise no Ploomes se decide por lá
  const pending = requests.filter((r) => r.status === 'pending' && r.source === 'open').sort((a, b) => a.startDate.localeCompare(b.startDate))
  const queue = pending.filter((r) => canApprove(r.userId))
  const waitingOthers = pending.filter((r) => !canApprove(r.userId) && r.userId !== me)
  const undecided = requests.filter((r) => r.status === 'approved' && isAbsenceKind(r.kind) && r.endDate >= today)
    .map((r) => ({ r, n: undecidedOf(r).length })).filter((x) => x.n > 0).sort((a, b) => a.r.startDate.localeCompare(b.r.startDate))
  const shown = people.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()))

  const setCreditOf = (id: string, patch: Partial<{ days: string; reason: string }>) =>
    setCredit((s) => ({ ...s, [id]: { ...(s[id] ?? { days: '', reason: '' }), ...patch } }))

  async function addCredit(id: string) {
    const c = credit[id]; const n = parseDays(c?.days ?? '')
    if (!n || busy) return
    setBusy(id)
    const ok = await submit({ userId: id, kind: 'adjustment', startDate: today, endDate: today, periods: [], amount: n, description: c.reason })
    setBusy(null)
    if (!ok) return
    setCreditOf(id, { days: '', reason: '' })
    useToastStore.getState().addToast(`${fmtSigned(n)} para ${nameOf(id)}`, 'success')
  }

  async function approve(r: TimeOffRequest) {
    setBusy(r.id)
    const ok = await decide(r.id, true)
    setBusy(null)
    if (ok) useToastStore.getState().addToast('Pedido aprovado', 'success')
  }

  const row = (r: TimeOffRequest, actions: boolean) => {
    const n = conflictsOf(r).length
    return (
      <div key={r.id} className="flex items-center gap-3 py-2.5 flex-wrap" data-testid="queue-row">
        <button onClick={() => onOpen(r.id)} className="flex-1 min-w-[220px] text-left">
          <span className="block text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>{nameOf(r.userId)} <span className="font-normal" style={{ color: 'var(--text-secondary)' }}>· {kindLabel(r)}</span></span>
          <span className="block text-[12px]" style={{ color: 'var(--text-tertiary)' }}>{requestWhen(r, day)}{r.description ? ` · ${r.description}` : ''}</span>
        </button>
        {n > 0 && <Badge size="sm" variant="yellow">{n} {n === 1 ? 'tarefa' : 'tarefas'} nas datas</Badge>}
        {usesCredits(r) && <span className="text-[13px] font-medium" style={{ color: amountColor(r.amount) }}>{fmtSigned(r.amount)}</span>}
        {actions ? <>
          <Button size="sm" variant="secondary" onClick={() => onOpen(r.id)}>Ver</Button>
          <Button size="sm" disabled={!!busy} onClick={() => approve(r)}>{busy === r.id ? 'Aprovando...' : 'Aprovar'}</Button>
        </> : <span className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>com {nameOf(directory.find((d) => d.id === r.userId)?.leader_id ?? undefined)}</span>}
      </div>
    )
  }

  return (
    <div>
      <Card title={`Para aprovar${queue.length ? ` (${queue.length})` : ''}`}>
        {queue.length ? <div className="divide-y" style={{ borderColor: 'var(--border-default)' }}>{queue.map((r) => row(r, true))}</div>
          : <p className="text-[13px]" style={{ color: 'var(--text-tertiary)' }}>Nenhum pedido esperando você.</p>}
        {waitingOthers.length > 0 && <div className="mt-3"><p className="text-[12px] font-medium" style={{ color: 'var(--text-tertiary)' }}>Esperando outro líder</p>{waitingOthers.map((r) => row(r, false))}</div>}
      </Card>

      {undecided.length > 0 && (
        <Card title="Ausências com tarefas sem decisão">
          {undecided.map(({ r, n }) => (
            <button key={r.id} onClick={() => onOpen(r.id)} className="w-full text-left flex items-center gap-3 py-2">
              <span className="flex-1 text-[13px]" style={{ color: 'var(--text-primary)' }}>{nameOf(r.userId)} <span style={{ color: 'var(--text-tertiary)' }}>· {requestWhen(r, day)}</span></span>
              <Badge size="sm" variant="yellow">{n} {n === 1 ? 'tarefa' : 'tarefas'}</Badge>
            </button>
          ))}
        </Card>
      )}

      <Card title="Pessoas" extra={people.length > 8 ? <div className="w-64"><SearchInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar pessoa..." /></div> : undefined}>
        {people.length === 0 ? <EmptyState title="Ninguém na sua equipe ainda." description="Um administrador define o líder de cada pessoa em Configurações, aba Usuários." /> : (
          <div className="overflow-x-auto"><table className="w-full text-[13px]">
            <thead><tr style={{ color: 'var(--text-tertiary)' }}>{['Pessoa', 'Líder', 'Disponível', 'Previsto', 'Em análise', 'Férias CLT', 'Créditos', 'Próxima ausência'].map((h, i) => <th key={h} className={`font-medium py-1.5 pr-4 ${i >= 2 && i <= 5 ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
              {shown.map((p) => {
                const b = balances[p.id] ?? { available: 0, planned: 0, pending: 0 }
                const next = requests.filter((r) => r.userId === p.id && r.status === 'approved' && isAbsenceKind(r.kind) && r.endDate >= today).sort((x, y) => x.startDate.localeCompare(y.startDate))[0]
                const leader = directory.find((d) => d.id === p.id)?.leader_id
                const c = credit[p.id]; const typed = !!c?.days.trim(); const n = parseDays(c?.days ?? '')
                const onKey = (e: { key: string }) => { if (e.key === 'Enter') void addCredit(p.id) }
                return (<Fragment key={p.id}>
                  <tr onClick={() => onPerson(p.id)} className="cursor-pointer hover:bg-[var(--surface-subtle)]" data-testid="person-row">
                    <td className="py-2 pr-4"><span className="flex items-center gap-2 font-medium" style={{ color: 'var(--text-primary)' }}><AvatarStack people={[{ name: p.name, memberId: p.id }]} size={24} />{p.name}{p.id === me && <span className="text-xs font-normal" style={{ color: 'var(--text-tertiary)' }}>(você)</span>}</span></td>
                    <td className="py-2 pr-4" style={{ color: 'var(--text-secondary)' }}>{leader ? nameOf(leader) : 'Sem líder'}</td>
                    <td className="py-2 pr-4 text-right font-medium" style={{ color: b.available < 0 ? 'var(--color-danger-text)' : 'var(--text-primary)' }}>{fmtDays(b.available)}</td>
                    <td className="py-2 pr-4 text-right" style={{ color: 'var(--text-secondary)' }}>{b.planned ? fmtSigned(b.planned) : '—'}</td>
                    <td className="py-2 pr-4 text-right" style={{ color: 'var(--text-secondary)' }}>{b.pending ? fmtSigned(b.pending) : '—'}</td>
                    <td className="py-2 pr-4 text-right whitespace-nowrap" title={clt[p.id]?.expiresOn ? `Vencem em ${day(clt[p.id].expiresOn!)}` : undefined} style={{ color: clt[p.id]?.balance < 0 ? 'var(--color-danger-text)' : 'var(--text-secondary)' }}>{clt[p.id] ? fmtDays(clt[p.id].balance) : '—'}</td>
                    <td className="py-1.5 pr-4" onClick={(e) => e.stopPropagation()} style={{ width: 120 }}>
                      {canApprove(p.id) ? <Input inputMode="decimal" className="!py-1.5 !px-3" value={c?.days ?? ''} onChange={(e) => setCreditOf(p.id, { days: e.target.value })} onKeyDown={onKey} placeholder="+ dias" aria-label={`Créditos para ${p.name}`} />
                        : <span title="Só o líder direto ou um administrador lança" style={{ color: 'var(--text-tertiary)' }}>—</span>}
                    </td>
                    <td className="py-2" style={{ color: 'var(--text-secondary)' }}>{next ? requestWhen(next, day) : '—'}</td>
                  </tr>
                  {typed && (
                    <tr data-testid="credit-row"><td colSpan={8} className="pb-3">
                      <div className="flex items-center gap-2 justify-end">
                        <span className="text-[12.5px] whitespace-nowrap" style={{ color: n ? amountColor(n) : 'var(--color-danger-text)' }}>{n ? `${fmtSigned(n)} para ${p.name}` : 'Digite os dias, como 1 ou 0,5'}</span>
                        <div className="w-72"><Input className="!py-1.5" value={c.reason} maxLength={2000} onChange={(e) => setCreditOf(p.id, { reason: e.target.value })} onKeyDown={onKey} placeholder="Justificativa (opcional), ex: prêmio" aria-label="Justificativa" /></div>
                        <Button size="sm" variant="ghost" onClick={() => setCreditOf(p.id, { days: '', reason: '' })}>Limpar</Button>
                        <Button size="sm" disabled={!n || !!busy} onClick={() => addCredit(p.id)}>{busy === p.id ? 'Salvando...' : n && n < 0 ? 'Descontar' : 'Adicionar'}</Button>
                      </div>
                    </td></tr>
                  )}
                </Fragment>)
              })}
            </tbody>
          </table></div>
        )}
      </Card>
      {people.length > 0 && <TeamCalendar people={shown} onOpen={onOpen} />}
    </div>
  )
}
