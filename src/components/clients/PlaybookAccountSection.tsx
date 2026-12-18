import { useMemo, useState } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { Client, ClientSlot, ModelSituation, ServiceFormat } from '@/types'
import { Field, Input, Select } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { SearchableSelect } from '@/components/ui/SearchableSelect'
import { MultiSelect } from '@/components/ui/MultiSelect'
import { MODEL_SITUATIONS, SERVICE_FORMATS, SLOTS, hasFunction } from '@/utils/playbook'

/** Bloco "Conta no modelo" (playbook de OE): FDE dono, FDEs Operadores, squad, formato, slot, situação,
 *  duração do ciclo e meta de WAU. */
export default function PlaybookAccountSection({ client }: { client: Client }) {
  const { teamDirectory, squads, projects, projectCycles, updateClient } = useAppStore()
  const userId = useAuthStore((s) => s.user?.id)
  const [editingDays, setEditingDays] = useState(false)
  const [daysDraft, setDaysDraft] = useState(String(client.cycleDays))
  const [reasonDraft, setReasonDraft] = useState('')
  const [wauDraft, setWauDraft] = useState<string | null>(null)

  const people = useMemo(() => teamDirectory.filter((p) => p.active), [teamDirectory])
  // Quem tem a função aparece primeiro; os demais continuam escolhíveis (a função é opcional no cadastro).
  const optionsFor = (fn: 'fde' | 'fde_operador') => [...people]
    .sort((a, b) => Number(hasFunction(b, fn)) - Number(hasFunction(a, fn)) || (a.name ?? '').localeCompare(b.name ?? ''))
    .map((p) => ({ id: p.id, label: p.name ?? p.email ?? '', sublabel: hasFunction(p, fn) ? (fn === 'fde' ? 'FDE' : 'FDE Operador') : undefined }))

  const openCycle = useMemo(() => {
    const ids = new Set(projects.filter((p) => p.clientIds.includes(client.id)).map((p) => p.id))
    return projectCycles.some((c) => ids.has(c.projectId) && c.status === 'in_progress')
  }, [projects, projectCycles, client.id])

  function saveDays() {
    const n = Number(daysDraft)
    if (!Number.isInteger(n) || n < 5 || n > 60 || !reasonDraft.trim()) return
    updateClient(client.id, {
      cycleDays: n,
      cycleDaysChanged: { from: client.cycleDays, to: n, at: new Date().toISOString(), byId: userId, reason: reasonDraft.trim() },
    })
    setEditingDays(false)
  }

  return (
    <section className="rounded-[var(--radius-lg)] border p-4 space-y-4" style={{ borderColor: 'var(--border-default)' }}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Conta no modelo (playbook de OE)</h3>
        <span className="text-xs px-2 py-0.5 rounded-[var(--radius-pill)]" style={{ background: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}>
          {openCycle ? 'Ciclo em andamento' : 'Sem ciclo em andamento (sustentação)'}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <Field label="FDE dono da conta">
          <SearchableSelect
            value={client.fdeOwnerId ?? ''}
            onChange={(id) => updateClient(client.id, { fdeOwnerId: id || undefined })}
            options={optionsFor('fde')}
            placeholder="Selecionar FDE..."
            emptyOptionLabel="Sem FDE"
          />
        </Field>
        <Field label="FDEs Operadores">
          <MultiSelect
            values={client.fdeOperatorIds}
            onChange={(ids) => updateClient(client.id, { fdeOperatorIds: ids })}
            options={optionsFor('fde_operador')}
            placeholder="Nenhum"
          />
        </Field>
        <Field label="Formato de atendimento">
          <Select
            value={client.serviceFormat ?? ''}
            onChange={(e) => updateClient(client.id, { serviceFormat: (e.target.value || undefined) as ServiceFormat | undefined })}
            title={SERVICE_FORMATS.find((f) => f.id === client.serviceFormat)?.hint}
          >
            <option value="">Não definido</option>
            {SERVICE_FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </Select>
        </Field>
        <Field label="Situação no modelo">
          <Select value={client.modelSituation} onChange={(e) => updateClient(client.id, { modelSituation: e.target.value as ModelSituation })}>
            {MODEL_SITUATIONS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </Select>
        </Field>
        <Field label="Squad">
          <Select value={client.squadId ?? ''} onChange={(e) => updateClient(client.id, { squadId: e.target.value || undefined })}>
            <option value="">Sem squad</option>
            {squads.map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}
          </Select>
        </Field>
        <Field label="Slot do FDE">
          <Select value={client.slot ?? ''} onChange={(e) => updateClient(client.id, { slot: (e.target.value || undefined) as ClientSlot | undefined })}>
            <option value="">Não definido</option>
            {SLOTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </Select>
        </Field>
        <Field label="Duração do ciclo">
          <div className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
            <span>{client.cycleDays} dias úteis</span>
            {client.cycleDaysChanged ? (
              <span className="text-xs" style={{ color: 'var(--text-tertiary)' }} title={client.cycleDaysChanged.reason}>
                (alterada de {client.cycleDaysChanged.from} em {new Date(client.cycleDaysChanged.at).toLocaleDateString('pt-BR')}; não muda mais)
              </span>
            ) : (
              <button className="text-xs underline" style={{ color: 'var(--text-tertiary)' }} onClick={() => { setDaysDraft(String(client.cycleDays)); setReasonDraft(''); setEditingDays(true) }}>
                alterar (uma única vez)
              </button>
            )}
          </div>
        </Field>
        <Field label="Meta de WAU (%)">
          <Input
            type="number" min={0} max={100}
            value={wauDraft ?? String(client.wauTarget)}
            onChange={(e) => setWauDraft(e.target.value)}
            onBlur={() => {
              const n = Number(wauDraft)
              if (wauDraft !== null && Number.isFinite(n) && n >= 0 && n <= 100 && n !== client.wauTarget) updateClient(client.id, { wauTarget: n })
              setWauDraft(null)
            }}
          />
        </Field>
      </div>

      <Modal
        open={editingDays}
        title="Alterar a duração do ciclo"
        onClose={() => setEditingDays(false)}
        footer={<>
          <Button variant="secondary" onClick={() => setEditingDays(false)}>Cancelar</Button>
          <Button onClick={saveDays} disabled={!reasonDraft.trim()}>Salvar</Button>
        </>}
      >
        <div className="space-y-4">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            O playbook permite ajustar a duração uma única vez por conta, no início do engajamento. Depois disso ela não muda mais.
          </p>
          <Field label="Dias úteis por ciclo">
            <Input type="number" min={5} max={60} value={daysDraft} onChange={(e) => setDaysDraft(e.target.value)} />
          </Field>
          <Field label="Motivo" required>
            <Input value={reasonDraft} onChange={(e) => setReasonDraft(e.target.value)} placeholder="Ex.: comitê do cliente é quinzenal" />
          </Field>
        </div>
      </Modal>
    </section>
  )
}
