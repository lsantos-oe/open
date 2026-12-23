import { ReactNode, useState } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { useTimeOffStore } from '@/stores/useTimeOffStore'
import { useToastStore } from '@/stores/useToastStore'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Field, Textarea } from '@/components/ui/Input'
import type { TimeOffRequest } from '@/types/timeOff'
import { DAY_LABEL, fmtDays, fmtSigned, isAbsenceKind, isPendingEdit, kindLabel, requestWhen, STATUS_STYLE, usesCredits } from '@/utils/timeOff'
import { localTodayISO } from '@/utils/closeOut'
import { ConflictList } from './ConflictList'
import { NewRequestModal } from './NewRequestModal'
import { TeamOverlap } from './TeamOverlap'
import { TaskResolution } from './TaskResolution'
import { useTimeOffContext } from './useTimeOffContext'

const Line = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex gap-3 text-[13px]"><span className="shrink-0 w-28" style={{ color: 'var(--text-tertiary)' }}>{label}</span><span className="min-w-0 whitespace-pre-wrap break-words" style={{ color: 'var(--text-primary)' }}>{children}</span></div>
)

export function RequestDetailModal({ request: r, onClose, onOpen }: { request: TimeOffRequest; onClose: () => void; onOpen: (id: string) => void }) {
  const { me, day, nameOf, canApprove, conflictsOf, work } = useTimeOffContext()
  const { balances, requests, decisions, decide, cancel } = useTimeOffStore()
  const clients = useAppStore((s) => s.clients)
  const [step, setStep] = useState<'view' | 'reject' | 'cancel' | 'edit'>('view')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const approver = canApprove(r.userId)
  const absence = isAbsenceKind(r.kind)
  const mine = r.userId === me
  const today = localTodayISO()
  const fromPloomes = r.source === 'ploomes'
  const canDecide = r.status === 'pending' && approver && !fromPloomes
  const canCancel = !fromPloomes && ((r.status === 'pending' && (mine || approver)) || (r.status === 'approved' && (approver || (mine && absence && r.startDate > today))))
  const canEdit = r.replaces !== undefined && !fromPloomes && r.kind !== 'clt_vacation' && (r.status === 'pending' || r.status === 'approved') && (approver || (mine && r.kind !== 'adjustment'))
  /** O que este pedido altera, a alteração dele que espera aprovação e o que ficou no lugar dele. */
  const original = r.replaces ? requests.find((x) => x.id === r.replaces) : undefined
  const pendingEdit = requests.find((x) => x.replaces === r.id && x.status === 'pending')
  const newer = r.status === 'cancelled' ? requests.find((x) => x.replaces === r.id && x.decidedAt && (x.status === 'approved' || x.status === 'cancelled')) : undefined
  const balance = balances[r.userId]
  const upcoming = absence && r.endDate >= today
  // O que já mudou não é desfeito: a pessoa precisa saber antes de cancelar
  const changed = decisions.filter((d) => d.requestId === r.id && d.decision !== 'keep')

  async function run(fn: () => Promise<boolean>, ok: string, close: boolean) {
    setBusy(true)
    const done = await fn()
    setBusy(false)
    if (!done) return
    useToastStore.getState().addToast(ok, 'success')
    setStep('view'); setNote('')
    if (close) onClose()
  }

  if (step === 'edit') return <NewRequestModal editing={r} onClose={() => setStep('view')} onCreated={(id) => { setStep('view'); if (id !== r.id) onOpen(id) }} />

  const footer = step === 'reject' ? <>
    <Button variant="secondary" onClick={() => setStep('view')}>Voltar</Button>
    <Button variant="danger" disabled={busy || !note.trim()} onClick={() => run(() => decide(r.id, false, note), 'Pedido recusado', true)}>Recusar pedido</Button>
  </> : step === 'cancel' ? <>
    <Button variant="secondary" onClick={() => setStep('view')}>Voltar</Button>
    <Button variant="danger" disabled={busy} onClick={() => run(() => cancel(r.id, note), r.status === 'approved' && r.amount !== 0 ? 'Cancelado e estornado no extrato' : 'Cancelado', true)}>Confirmar cancelamento</Button>
  </> : <>
    {canCancel && <Button variant="ghost" onClick={() => setStep('cancel')}>{r.status === 'approved' && !absence ? 'Estornar' : mine && r.status === 'pending' ? 'Cancelar pedido' : 'Cancelar'}</Button>}
    {canEdit && <Button variant="secondary" onClick={() => setStep('edit')}>Editar</Button>}
    {canDecide && <>
      <Button variant="danger" onClick={() => setStep('reject')}>Recusar</Button>
      <Button disabled={busy} onClick={() => run(() => decide(r.id, true), 'Pedido aprovado', !absence || conflictsOf(r).length === 0)}>Aprovar</Button>
    </>}
    {!canDecide && <Button variant="secondary" onClick={onClose}>Fechar</Button>}
  </>

  const conflicts = r.status === 'pending' ? conflictsOf(r) : []
  const project = r.projectId && work.projects.find((p) => p.id === r.projectId)?.name
  const client = r.clientId && clients.find((c) => c.id === r.clientId)?.name

  return (
    <Modal open size="lg" title={`${kindLabel(r)}: ${nameOf(r.userId)}`} onClose={onClose} footer={footer}
      headerExtra={<Badge variant={STATUS_STYLE[r.status].variant}>{STATUS_STYLE[r.status].label}</Badge>}>
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Line label="Quando">{requestWhen(r, day)}</Line>
          <Line label="Créditos">{!usesCredits(r) ? 'Não mexe nos créditos' : fmtSigned(r.amount)}</Line>
          {original && <Line label="Altera">{requestWhen(original, day)} ({fmtSigned(original.amount)}){isPendingEdit(r) ? '. Continua valendo até a decisão.' : ''}</Line>}
          {r.kind === 'extra' && r.breakdown.length > 0 && (
            <Line label="Cálculo">{r.breakdown.map((b) => `${day(b.date)} (${DAY_LABEL[b.day]}): ${b.periods.length} × 0,5 × ${b.mult.toLocaleString('pt-BR')} = ${fmtDays(b.value)}`).join('\n')}</Line>
          )}
          {(client || project) && <Line label="Para">{[client, project].filter(Boolean).join(' · ')}</Line>}
          {r.description && <Line label={r.kind === 'adjustment' ? 'Motivo' : 'Descrição'}>{r.description}</Line>}
          {r.status === 'pending' && balance && usesCredits(r) && <Line label="Saldo hoje">{fmtDays(balance.available)}{balance.planned !== 0 && ` (${fmtSigned(balance.planned)} previsto)`}</Line>}
          {fromPloomes ? <Line label="Origem">Ploomes. Para mudar ou cancelar, altere o card por lá e atualize o Open.</Line>
            : <Line label="Pedido por">{nameOf(r.createdBy)} em {day(r.createdAt.slice(0, 10))}</Line>}
          {r.decidedAt && <Line label={r.status === 'rejected' ? 'Recusado por' : 'Aprovado por'}>{nameOf(r.decidedBy)} em {day(r.decidedAt.slice(0, 10))}{r.decisionNote ? `\n${r.decisionNote}` : ''}</Line>}
          {r.cancelledAt && <Line label={fromPloomes ? 'Cancelado' : 'Cancelado por'}>{fromPloomes ? '' : `${nameOf(r.cancelledBy)} em `}{day(r.cancelledAt.slice(0, 10))}{r.cancelNote ? `\n${r.cancelNote}` : ''}</Line>}
        </div>

        {(pendingEdit || newer) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-lg)] px-3 py-2 text-[13px]" style={{ background: 'var(--badge-amber-bg)', color: 'var(--text-primary)' }}>
            <span className="min-w-0">{pendingEdit ? `Alteração em análise: ${requestWhen(pendingEdit, day)} (${fmtSigned(pendingEdit.amount)}).` : 'Este pedido foi alterado.'}</span>
            <Button size="sm" variant="secondary" onClick={() => onOpen((pendingEdit ?? newer)!.id)}>{pendingEdit ? 'Ver alteração' : 'Ver o atual'}</Button>
          </div>
        )}
        {step === 'reject' && <Field label="Motivo da recusa" required hint="A pessoa recebe este texto."><Textarea autoFocus value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
        {step === 'cancel' && (
          <div className="space-y-3">
            {changed.length > 0 && (
              <div className="rounded-[var(--radius-lg)] p-3 text-[13px]" style={{ background: 'var(--badge-amber-bg)', color: 'var(--text-primary)' }}>
                <p className="font-medium mb-1" style={{ color: 'var(--color-warning-text)' }}>As tarefas já mudadas não voltam sozinhas:</p>
                <ul>{changed.map((d) => <li key={d.entryId}>· {d.entryName}: {d.decision === 'postpone' ? 'adiada' : 'passada'} {d.detail}</li>)}</ul>
              </div>
            )}
            <Field label="Observação"><Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Opcional" /></Field>
          </div>
        )}
        {step === 'view' && absence && (r.status === 'pending' || (r.status === 'approved' && upcoming)) && <TeamOverlap userId={r.userId} startDate={r.startDate} endDate={r.endDate} periods={r.periods} />}
        {step === 'view' && r.status === 'pending' && (
          <ConflictList conflicts={conflicts} day={day} title={`${mine ? 'Você' : nameOf(r.userId)} tem ${conflicts.length} ${conflicts.length === 1 ? 'tarefa' : 'tarefas'} nessas datas. Depois da aprovação, dá para adiar, passar ou manter cada uma.`} />
        )}
        {step === 'view' && r.status === 'approved' && upcoming && (mine || approver) && (
          <div>
            <h3 className="text-[13px] font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>Tarefas nessas datas</h3>
            <TaskResolution request={r} />
          </div>
        )}
        {step === 'view' && r.status === 'cancelled' && changed.length > 0 && (
          <div className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
            <p className="font-medium">Tarefas mudadas antes do cancelamento (não foram desfeitas):</p>
            <ul>{changed.map((d) => <li key={d.entryId}>· {d.entryName}: {d.decision === 'postpone' ? 'adiada' : 'passada'} {d.detail}</li>)}</ul>
          </div>
        )}
      </div>
    </Modal>
  )
}
