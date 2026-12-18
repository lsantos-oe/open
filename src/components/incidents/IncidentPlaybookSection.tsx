import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAppStore } from '@/store/useAppStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { Incident, IncidentEvolution, RequestChannel, RequestType } from '@/types'
import { Field, Input, Select } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { MultiSelect } from '@/components/ui/MultiSelect'
import { SearchableSelect } from '@/components/ui/SearchableSelect'
import { contactsForClients } from '@/utils/contacts'
import { localTodayISO } from '@/utils/closeOut'
import { REQUEST_CATEGORIES, REQUEST_CHANNELS, REQUEST_TYPES } from '@/utils/playbook'

const DECISIONS: { id: IncidentEvolution['decision']; label: string; hint: string }[] = [
  { id: 'new_project', label: 'Abrir projeto novo', hint: 'Cria um projeto do tipo Frente, com a fase de diagnóstico, ligado a esta solicitação.' },
  { id: 'existing_project', label: 'Levar para um projeto existente', hint: 'Liga a solicitação a um projeto da conta, para entrar no próximo ciclo.' },
  { id: 'postponed', label: 'Adiar', hint: 'Fica registrada com a data de revisão.' },
  { id: 'declined', label: 'Recusar', hint: 'Fica registrada com o motivo.' },
]

/** Solicitação de sustentação no playbook de OE: tipo, categorias, canal, solicitante, horas e o botão Evoluir. */
export default function IncidentPlaybookSection({ incident }: { incident: Incident }) {
  const navigate = useNavigate()
  const { contacts, clients, projects, teamDirectory, incidentTimeLogs, updateIncident, addTimeLog, deleteTimeLog, evolveIncident } = useAppStore()
  const me = useAuthStore((s) => s.user?.id)

  const clientContacts = useMemo(() => contactsForClients(contacts, incident.clientIds), [contacts, incident.clientIds])
  const logs = useMemo(() => incidentTimeLogs.filter((l) => l.incidentId === incident.id), [incidentTimeLogs, incident.id])
  const totalHours = logs.reduce((n, l) => n + l.hours, 0)
  const nameOf = (id?: string) => teamDirectory.find((p) => p.id === id)?.name ?? '—'

  const [logDate, setLogDate] = useState(localTodayISO())
  const [logHours, setLogHours] = useState('')
  const [logNote, setLogNote] = useState('')

  // Evoluir
  const fdeOwnerId = clients.find((c) => incident.clientIds.includes(c.id) && c.fdeOwnerId)?.fdeOwnerId
  const [showEvolve, setShowEvolve] = useState(false)
  const [decision, setDecision] = useState<IncidentEvolution['decision']>('new_project')
  const [projectName, setProjectName] = useState('')
  const [projectId, setProjectId] = useState('')
  const [fdeId, setFdeId] = useState('')
  const [note, setNote] = useState('')
  const [reviewAt, setReviewAt] = useState('')
  const accountProjects = projects.filter((p) => !p.archived && p.clientIds.some((id) => incident.clientIds.includes(id)))

  function openEvolve() {
    setDecision('new_project'); setProjectName(incident.title); setProjectId(''); setFdeId(fdeOwnerId ?? me ?? ''); setNote(''); setReviewAt('')
    setShowEvolve(true)
  }

  const canEvolve = decision === 'new_project' ? !!projectName.trim() && !!fdeId
    : decision === 'existing_project' ? !!projectId
    : decision === 'postponed' ? !!reviewAt
    : !!note.trim()

  function confirmEvolve() {
    if (!canEvolve) return
    const fde = teamDirectory.find((p) => p.id === fdeId)
    const pid = evolveIncident(
      incident.id,
      { decision, note: note.trim() || undefined, projectId: decision === 'existing_project' ? projectId : undefined, reviewAt: reviewAt || undefined },
      decision === 'new_project' ? { name: projectName.trim(), pm: fde?.name ?? '', pmMemberId: fdeId } : undefined,
    )
    setShowEvolve(false)
    if (decision === 'new_project' && pid) navigate(`/projects/${pid}`)
  }

  function submitLog() {
    const h = Number(logHours.replace(',', '.'))
    if (!Number.isFinite(h) || h <= 0 || h > 24) return
    addTimeLog({ incidentId: incident.id, userId: me, date: logDate, hours: h, note: logNote.trim() || undefined })
    setLogHours(''); setLogNote('')
  }

  const evo = incident.evolution
  const evoProject = evo?.projectId ? projects.find((p) => p.id === evo.projectId) : undefined

  return (
    <section className="rounded-[var(--radius-lg)] border p-4 space-y-4" style={{ borderColor: 'var(--border-default)' }}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Triagem (playbook de OE)</h3>
        {incident.requestType === 'evolucao' && !evo && (
          <Button size="sm" onClick={openEvolve}>Evoluir…</Button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Field label="Tipo" hint="Incidente: algo que funcionava parou. Ajuste: mudança pequena sem impacto em processo. Evolução: algo novo; vai para o FDE.">
          <Select value={incident.requestType ?? ''} onChange={(e) => updateIncident(incident.id, { requestType: (e.target.value || undefined) as RequestType | undefined })}>
            <option value="">Sem tipo</option>
            {REQUEST_TYPES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </Select>
        </Field>
        <Field label="Categorias">
          <MultiSelect values={incident.categories} onChange={(categories) => updateIncident(incident.id, { categories })} placeholder="—" options={REQUEST_CATEGORIES.map((c) => ({ id: c, label: c }))} />
        </Field>
        <Field label="Canal de entrada">
          <Select value={incident.channel ?? ''} onChange={(e) => updateIncident(incident.id, { channel: (e.target.value || undefined) as RequestChannel | undefined })}>
            <option value="">Não informado</option>
            {REQUEST_CHANNELS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </Select>
        </Field>
        <Field label="Solicitante">
          <SearchableSelect
            value={incident.requesterContactId ?? ''}
            onChange={(id) => updateIncident(incident.id, { requesterContactId: id || undefined })}
            options={clientContacts.map((c) => ({ id: c.id, label: c.name, sublabel: c.role }))}
            placeholder="Selecionar contato..."
            emptyOptionLabel="Não informado"
          />
        </Field>
      </div>

      {evo && (
        <div className="text-sm p-3 rounded-[var(--radius-md)]" style={{ background: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}>
          <strong style={{ color: 'var(--text-primary)' }}>{DECISIONS.find((d) => d.id === evo.decision)?.label}</strong>
          {' '}em {new Date(evo.at).toLocaleDateString('pt-BR')} por {nameOf(evo.byId)}
          {evoProject && <> · <Link to={`/projects/${evoProject.id}`} className="underline">{evoProject.name}</Link></>}
          {evo.reviewAt && <> · rever em {evo.reviewAt.split('-').reverse().join('/')}</>}
          {evo.note && <p className="mt-1 text-xs">{evo.note}</p>}
          <button className="ml-2 text-xs underline" style={{ color: 'var(--text-tertiary)' }} onClick={openEvolve}>refazer</button>
        </div>
      )}

      <div>
        <div className="flex items-center justify-between mb-2">
          <p className="text-[13px] font-medium" style={{ color: 'var(--text-secondary)' }}>Esforço registrado</p>
          <span className="text-sm font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{totalHours.toLocaleString('pt-BR')} h</span>
        </div>
        <form className="flex flex-wrap gap-2 mb-2" onSubmit={(e) => { e.preventDefault(); submitLog() }}>
          <Input type="date" value={logDate} onChange={(e) => setLogDate(e.target.value)} style={{ width: 150 }} />
          <Input value={logHours} onChange={(e) => setLogHours(e.target.value)} placeholder="Horas (ex.: 1,5)" style={{ width: 130 }} inputMode="decimal" />
          <Input value={logNote} onChange={(e) => setLogNote(e.target.value)} placeholder="O que foi feito (opcional)" className="flex-1 min-w-[180px]" />
          <Button size="sm" type="submit" disabled={!logHours.trim()}>Lançar</Button>
        </form>
        {logs.length > 0 && (
          <div className="divide-y text-sm" style={{ borderColor: 'var(--border-default)' }}>
            {logs.map((l) => (
              <div key={l.id} className="flex items-center gap-3 py-1.5">
                <span className="tabular-nums w-24" style={{ color: 'var(--text-tertiary)' }}>{l.date.split('-').reverse().join('/')}</span>
                <span className="tabular-nums w-14 font-medium" style={{ color: 'var(--text-primary)' }}>{l.hours.toLocaleString('pt-BR')} h</span>
                <span className="w-40 truncate" style={{ color: 'var(--text-secondary)' }}>{nameOf(l.userId)}</span>
                <span className="flex-1 truncate" style={{ color: 'var(--text-secondary)' }}>{l.note}</span>
                <button className="text-xs" style={{ color: 'var(--text-tertiary)' }} onClick={() => deleteTimeLog(l.id)} title="Excluir lançamento">×</button>
              </div>
            ))}
          </div>
        )}
      </div>

      <Modal
        open={showEvolve}
        title="Evoluir solicitação"
        onClose={() => setShowEvolve(false)}
        footer={<>
          <Button variant="secondary" onClick={() => setShowEvolve(false)}>Cancelar</Button>
          <Button onClick={confirmEvolve} disabled={!canEvolve}>Registrar decisão</Button>
        </>}
      >
        <div className="space-y-4">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Evolução não é feita em sustentação. O FDE dono da conta decide se ela vira um projeto (diagnóstico e ciclo), entra num projeto existente, fica para depois ou é recusada.
          </p>
          <div className="grid grid-cols-2 gap-2">
            {DECISIONS.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setDecision(d.id)}
                className="text-left p-3 rounded-[var(--radius-md)] border"
                style={{ borderColor: decision === d.id ? 'var(--text-primary)' : 'var(--border-default)', background: decision === d.id ? 'var(--surface-subtle)' : 'transparent' }}
              >
                <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{d.label}</p>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-tertiary)' }}>{d.hint}</p>
              </button>
            ))}
          </div>
          {decision === 'new_project' && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Nome do projeto" required>
                <Input value={projectName} onChange={(e) => setProjectName(e.target.value)} />
              </Field>
              <Field label="FDE" required>
                <SearchableSelect
                  value={fdeId}
                  onChange={setFdeId}
                  options={teamDirectory.filter((p) => p.active).map((p) => ({ id: p.id, label: p.name ?? p.email ?? '' }))}
                  placeholder="Selecionar FDE..."
                />
              </Field>
            </div>
          )}
          {decision === 'existing_project' && (
            <Field label="Projeto" required>
              <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">Selecionar...</option>
                {accountProjects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
          )}
          {decision === 'postponed' && (
            <Field label="Rever em" required>
              <Input type="date" value={reviewAt} onChange={(e) => setReviewAt(e.target.value)} />
            </Field>
          )}
          <Field label={decision === 'declined' ? 'Motivo' : 'Observação'} required={decision === 'declined'}>
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      </Modal>
    </section>
  )
}
