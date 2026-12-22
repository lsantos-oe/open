import { useMemo, useState } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Field, Input } from '@/components/ui/Input'
import { byTitle, groupAccounts, personName } from '@/utils/orgTree'
import type { Squad } from '@/types'

interface Item { id: string; label: string; sublabel?: string }

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Lista com busca e caixas de seleção. O que já estava marcado ao abrir vem primeiro; no mais, segue a ordem recebida. */
function PickList({ title, items, values, onChange, empty }: { title: string; items: Item[]; values: string[]; onChange: (ids: string[]) => void; empty: string }) {
  const [query, setQuery] = useState('')
  const [first] = useState(() => new Set(values))
  const shown = useMemo(() => {
    const q = fold(query.trim())
    return items
      .filter((i) => !q || fold(`${i.label} ${i.sublabel ?? ''}`).includes(q))
      .sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id)))
  }, [items, query, first])
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
        {title} <span style={{ color: 'var(--text-tertiary)' }}>({values.length})</span>
      </p>
      <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar..." aria-label={`Buscar ${title.toLowerCase()}`} />
      <div className="mt-2 overflow-y-auto rounded-[var(--radius-lg)] border p-1" style={{ height: 300, borderColor: 'var(--border-default)' }}>
        {shown.length === 0 && <p className="text-[13px] p-2" style={{ color: 'var(--text-tertiary)' }}>{items.length === 0 ? empty : 'Nada encontrado.'}</p>}
        {shown.map((i) => (
          <label key={i.id} className="flex items-center gap-2 px-2 py-1.5 rounded-[var(--radius-sm)] cursor-pointer hover:bg-[var(--surface-subtle)]">
            <input
              type="checkbox"
              checked={values.includes(i.id)}
              onChange={() => onChange(values.includes(i.id) ? values.filter((v) => v !== i.id) : [...values, i.id])}
              className="shrink-0 accent-[var(--text-primary)]"
            />
            <span className="min-w-0">
              <span className="block text-[13px] truncate" style={{ color: 'var(--text-primary)' }} title={i.label}>{i.label}</span>
              {i.sublabel && <span className="block text-[11.5px] truncate" style={{ color: 'var(--text-tertiary)' }} title={i.sublabel}>{i.sublabel}</span>}
            </span>
          </label>
        ))}
      </div>
    </div>
  )
}

/** Squad novo (sem `squad`) ou existente: nome, contas e, para administradores, pessoas. Nada é gravado até Salvar. */
export function SquadModal({ squad, onClose }: { squad?: Squad; onClose: () => void }) {
  const { squads, squadMembers, teamDirectory, clients, clientGroups, createSquad, deleteSquad, renameSquad, setSquadPeople, setSquadClients } = useAppStore()
  const isAdmin = useAuthStore((s) => s.profile?.role === 'admin')
  const [name, setName] = useState(squad?.name ?? '')
  const [people, setPeople] = useState(() => squadMembers.filter((m) => m.squad_id === squad?.id).map((m) => m.user_id))
  const [accounts, setAccounts] = useState(() => clients.filter((c) => squad && c.squadId === squad.id).map((c) => c.id))
  const [saving, setSaving] = useState(false)

  const peopleItems = useMemo(
    () => teamDirectory.filter((p) => p.active || people.includes(p.id)).sort(byTitle).map((p) => ({ id: p.id, label: personName(p), sublabel: p.job_title ?? undefined })),
    [teamDirectory, people],
  )
  const accountItems = useMemo(
    () => groupAccounts(clients, clientGroups).flatMap((g) => g.accounts.map((c) => {
      const other = c.squadId && c.squadId !== squad?.id ? squads.find((q) => q.id === c.squadId) : undefined
      const move = other && (accounts.includes(c.id) ? `Sai de ${other.name}` : `Hoje em ${other.name}`)
      return { id: c.id, label: c.name, sublabel: [g.name, move].filter(Boolean).join(' · ') || undefined }
    })),
    [clients, clientGroups, squads, squad?.id, accounts],
  )

  async function save() {
    setSaving(true)
    const id = squad ? squad.id : await createSquad(name)
    if (!id) { setSaving(false); return } // o motivo já apareceu no aviso; a janela fica aberta
    if (squad) await renameSquad(id, name)
    if (isAdmin) await setSquadPeople(id, people)
    await setSquadClients(id, accounts)
    onClose()
  }

  function remove() {
    if (!squad || !window.confirm(`Excluir o squad "${squad.name}"? As contas e as pessoas ficam sem este squad.`)) return
    void deleteSquad(squad.id)
    onClose()
  }
  const canDelete = squad && (isAdmin || !squadMembers.some((m) => m.squad_id === squad.id))

  return (
    <Modal
      open
      title={squad ? 'Editar squad' : 'Novo squad'}
      size="lg"
      onClose={onClose}
      footer={
        <>
          {canDelete && <button type="button" className="text-xs mr-auto" style={{ color: 'var(--color-danger-text)' }} onClick={remove}>Excluir squad</button>}
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} disabled={saving || !name.trim()}>Salvar</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Nome" required>
          <Input autoFocus={!squad} value={name} maxLength={80} placeholder="Ex: Squad 03" onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className={`grid grid-cols-1 gap-4 ${isAdmin ? 'sm:grid-cols-2' : ''}`}>
          {isAdmin && <PickList title="Pessoas" items={peopleItems} values={people} onChange={setPeople} empty="Nenhuma pessoa com acesso." />}
          <PickList title="Contas" items={accountItems} values={accounts} onChange={setAccounts} empty="Nenhuma conta cadastrada." />
        </div>
        <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
          Uma pessoa pode estar em mais de um squad. Uma conta fica em um só.{isAdmin ? '' : ' As pessoas são definidas por um administrador.'}
        </p>
      </div>
    </Modal>
  )
}
