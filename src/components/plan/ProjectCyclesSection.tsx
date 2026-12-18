import { useMemo, useState } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { Project, ProjectCycle } from '@/types'
import { Button } from '@/components/ui/Button'
import { Field, Input, Select } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { contactsForClients } from '@/utils/contacts'
import { localTodayISO } from '@/utils/closeOut'
import { addWorkdays, parseHolidays, toISODate } from '@/utils/businessDays'
import { cycleDay, entryFitsCycle } from '@/utils/playbook'
import { parseISO } from 'date-fns'

const fmt = (iso?: string) => (iso ? iso.split('-').reverse().join('/') : '—')
const STATUS_LABEL: Record<ProjectCycle['status'], string> = { planned: 'Planejado', in_progress: 'Em andamento', closed: 'Encerrado' }

const GATES = [
  'Entregas no ar contra o critério de pronto',
  'Usuários-chave treinados',
  'Documentação da conta atualizada e entregue ao cliente',
  'Indicadores de valor medidos',
  'Pesquisa de satisfação enviada aos avaliadores',
]

/** Ciclos do projeto (playbook de OE): janelas de N dias úteis, como sprints, independentes das fases. */
export default function ProjectCyclesSection({ project }: { project: Project }) {
  const { projectCycles, contacts, clients, settings, createCycle, updateCycle, deleteCycle } = useAppStore()
  const cycles = useMemo(() => projectCycles.filter((c) => c.projectId === project.id).sort((a, b) => a.number - b.number), [projectCycles, project.id])
  const clientContacts = useMemo(() => contactsForClients(contacts, project.clientIds), [contacts, project.clientIds])
  const cycleDays = clients.find((c) => c.id === project.clientIds[0])?.cycleDays ?? 20
  const today = localTodayISO()
  const allEntries = useMemo(() => project.phases.flatMap((ph) => ph.entries), [project.phases])

  const [showNew, setShowNew] = useState(false)
  const [startDraft, setStartDraft] = useState('')
  const [accepting, setAccepting] = useState<ProjectCycle | null>(null)
  const [acceptBy, setAcceptBy] = useState('')
  const [acceptAt, setAcceptAt] = useState(today)
  const [closing, setClosing] = useState<ProjectCycle | null>(null)
  const [gates, setGates] = useState<boolean[]>([])
  const [outcome, setOutcome] = useState<'success' | 'failure' | ''>('')
  const [decision, setDecision] = useState<'renew' | 'reduce' | 'end' | ''>('')
  const [closingNote, setClosingNote] = useState('')

  function openNew() {
    const last = cycles[cycles.length - 1]
    const start = last ? toISODate(addWorkdays(parseISO(last.endDate), 1, parseHolidays(settings.holidays), settings.workdays)) : today
    setStartDraft(start)
    setShowNew(true)
  }

  function openClose(c: ProjectCycle) {
    setClosing(c); setGates(GATES.map(() => false)); setOutcome(c.outcome ?? ''); setDecision(c.clientDecision ?? ''); setClosingNote(c.closingNote ?? '')
  }

  async function confirmClose() {
    if (!closing || !outcome || !decision || gates.some((g) => !g)) return
    const ok = await updateCycle(closing.id, { status: 'closed', outcome, clientDecision: decision, closingNote: closingNote.trim() || undefined, closedAt: new Date().toISOString() })
    if (ok) setClosing(null)
  }

  async function confirmAccept() {
    if (!accepting || !acceptBy || !acceptAt) return
    const ok = await updateCycle(accepting.id, { planAcceptedBy: acceptBy, planAcceptedAt: acceptAt })
    if (ok) setAccepting(null)
  }

  return (
    <section aria-label="Ciclos">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>Ciclos</h2>
          <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
            Janelas de {cycleDays} dias úteis, como sprints. Cada tarefa pode entrar num ciclo e precisa caber nele. Sem ciclo em andamento, a conta está em sustentação.
          </p>
        </div>
        <Button size="sm" onClick={openNew}>+ Abrir ciclo</Button>
      </div>

      {cycles.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--text-tertiary)' }}>Nenhum ciclo ainda.</p>
      ) : (
        <div className="space-y-2">
          {cycles.map((c) => {
            const { day, total } = cycleDay(c, today, settings.holidays, settings.workdays)
            const inCycle = allEntries.filter((e) => e.cycleId === c.id)
            const outside = inCycle.filter((e) => !entryFitsCycle(e, c)).length
            const done = inCycle.filter((e) => e.status === 'done').length
            const accepter = clientContacts.find((k) => k.id === c.planAcceptedBy) ?? contacts.find((k) => k.id === c.planAcceptedBy)
            return (
              <div key={c.id} className="p-3 rounded-[var(--radius-lg)] border" style={{ borderColor: 'var(--border-default)' }}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Ciclo {c.number}</span>
                  <span className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{fmt(c.startDate)} a {fmt(c.endDate)}</span>
                  <span className="text-xs px-2 py-0.5 rounded-[var(--radius-pill)]" style={{ background: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}>{STATUS_LABEL[c.status]}</span>
                  {c.status === 'in_progress' && (
                    <span className="text-xs font-medium tabular-nums" style={{ color: day > total ? 'var(--color-danger-text)' : 'var(--color-info-text)' }}>
                      {day > total ? `Passou do fim (dia ${day} de ${total})` : `Dia ${day} de ${total}`}
                    </span>
                  )}
                  <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{done}/{inCycle.length} tarefas concluídas</span>
                  {outside > 0 && <span className="text-xs" style={{ color: 'var(--color-warning-text)' }}>{outside} fora da janela</span>}
                  <div className="flex-1" />
                  {c.status === 'planned' && (
                    <>
                      {!c.planAcceptedAt
                        ? <Button size="sm" variant="secondary" onClick={() => { setAccepting(c); setAcceptBy(''); setAcceptAt(today) }}>Registrar aceite do plano</Button>
                        : <Button size="sm" onClick={() => updateCycle(c.id, { status: 'in_progress' })}>Iniciar ciclo</Button>}
                      <button className="text-xs" style={{ color: 'var(--text-tertiary)' }} onClick={() => { if (confirm(`Excluir o ciclo ${c.number}? As tarefas ficam no projeto, sem ciclo.`)) deleteCycle(c.id) }}>excluir</button>
                    </>
                  )}
                  {c.status === 'in_progress' && <Button size="sm" variant="secondary" onClick={() => openClose(c)}>Encerrar ciclo</Button>}
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs" style={{ color: 'var(--text-tertiary)' }}>
                  <span>Aceite: {c.planAcceptedAt ? `${fmt(c.planAcceptedAt)}${accepter ? ` por ${accepter.name}` : ''}` : 'pendente'}</span>
                  <label className="flex items-center gap-1">
                    <input type="checkbox" checked={!!c.billed} onChange={(e) => updateCycle(c.id, { billed: e.target.checked })} /> Cobrado
                  </label>
                  <span className="flex items-center gap-1">Alocação
                    <input className="bg-transparent border-b outline-none w-28" style={{ borderColor: 'var(--border-default)' }} defaultValue={c.allocation ?? ''} placeholder="ex.: 1 dupla"
                      onBlur={(e) => { if ((e.target.value || undefined) !== c.allocation) updateCycle(c.id, { allocation: e.target.value || undefined }) }} />
                  </span>
                  <span className="flex items-center gap-1">Contrato/aditivo
                    <input className="bg-transparent border-b outline-none w-32" style={{ borderColor: 'var(--border-default)' }} defaultValue={c.contractRef ?? ''} placeholder="referência"
                      onBlur={(e) => { if ((e.target.value || undefined) !== c.contractRef) updateCycle(c.id, { contractRef: e.target.value || undefined }) }} />
                  </span>
                  {c.status === 'closed' && (
                    <span>
                      Desfecho: <strong>{c.outcome === 'success' ? 'bem-sucedido' : 'malsucedido'}</strong> · cliente {c.clientDecision === 'renew' ? 'renova' : c.clientDecision === 'reduce' ? 'reduz' : 'encerra'}
                    </span>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <Modal open={showNew} title="Abrir ciclo" onClose={() => setShowNew(false)} footer={<>
        <Button variant="secondary" onClick={() => setShowNew(false)}>Cancelar</Button>
        <Button disabled={!startDraft} onClick={() => { createCycle(project.id, startDraft); setShowNew(false) }}>Abrir</Button>
      </>}>
        <div className="space-y-3">
          <Field label="Primeiro dia útil do ciclo" required>
            <Input type="date" value={startDraft} onChange={(e) => setStartDraft(e.target.value)} />
          </Field>
          <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
            O fim é calculado com {cycleDays} dias úteis e não se move com atraso do cliente. Entram na fase "Ciclos" os marcos de plano aprovado e de fechamento, e as tarefas de documento de avanço, medição dos indicadores e envio da pesquisa. Depois, ligue as tarefas de escopo ao ciclo pelo campo Ciclo de cada tarefa.
          </p>
        </div>
      </Modal>

      <Modal open={!!accepting} title={`Aceite do plano · Ciclo ${accepting?.number ?? ''}`} onClose={() => setAccepting(null)} footer={<>
        <Button variant="secondary" onClick={() => setAccepting(null)}>Cancelar</Button>
        <Button disabled={!acceptBy || !acceptAt} onClick={confirmAccept}>Registrar</Button>
      </>}>
        <div className="space-y-3">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Sem o plano aprovado pelo responsável do cliente, a construção não começa.</p>
          <Field label="Quem aprovou (contato do cliente)" required>
            <Select value={acceptBy} onChange={(e) => setAcceptBy(e.target.value)}>
              <option value="">Selecionar...</option>
              {clientContacts.map((k) => <option key={k.id} value={k.id}>{k.name}{k.role ? ` (${k.role})` : ''}</option>)}
            </Select>
          </Field>
          <Field label="Quando" required>
            <Input type="date" value={acceptAt} onChange={(e) => setAcceptAt(e.target.value)} />
          </Field>
        </div>
      </Modal>

      <Modal open={!!closing} title={`Encerrar Ciclo ${closing?.number ?? ''}`} onClose={() => setClosing(null)} footer={<>
        <Button variant="secondary" onClick={() => setClosing(null)}>Cancelar</Button>
        <Button disabled={!outcome || !decision || gates.some((g) => !g)} onClick={confirmClose}>Encerrar</Button>
      </>}>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <p className="text-[13px] font-medium" style={{ color: 'var(--text-secondary)' }}>Portões de saída</p>
            {GATES.map((g, i) => (
              <label key={g} className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
                <input type="checkbox" checked={gates[i] ?? false} onChange={(e) => setGates((prev) => prev.map((v, j) => (j === i ? e.target.checked : v)))} />
                {g}
              </label>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Desfecho" required hint="Ciclo honesto: entregar tudo e não mover os indicadores é um ciclo malsucedido.">
              <Select value={outcome} onChange={(e) => setOutcome(e.target.value as 'success' | 'failure' | '')}>
                <option value="">Selecionar...</option>
                <option value="success">Bem-sucedido</option>
                <option value="failure">Malsucedido</option>
              </Select>
            </Field>
            <Field label="Decisão do cliente" required>
              <Select value={decision} onChange={(e) => setDecision(e.target.value as 'renew' | 'reduce' | 'end' | '')}>
                <option value="">Selecionar...</option>
                <option value="renew">Renova</option>
                <option value="reduce">Reduz</option>
                <option value="end">Encerra</option>
              </Select>
            </Field>
          </div>
          <Field label="Observação">
            <Input value={closingNote} onChange={(e) => setClosingNote(e.target.value)} placeholder="Leitura dos indicadores, pendências…" />
          </Field>
        </div>
      </Modal>
    </section>
  )
}
