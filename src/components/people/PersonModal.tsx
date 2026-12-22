import { useEffect, useMemo, useState } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Field, Input, Select } from '@/components/ui/Input'
import { MultiSelect } from '@/components/ui/MultiSelect'
import { SearchableSelect } from '@/components/ui/SearchableSelect'
import { AvatarStack } from '@/components/ui/AvatarStack'
import { USER_FUNCTIONS } from '@/utils/playbook'
import { personName, squadsOf } from '@/utils/orgTree'
import type { UserFunction, UserRole } from '@/types/database'

interface Props {
  personId: string | null
  onClose: () => void
  /** Próxima pessoa da lista, para preencher várias em sequência. */
  nextId?: string
  onNext?: (id: string) => void
}

/** Edição de uma pessoa (só administradores): cargo, líder, squads, função no playbook, papel e acesso. */
export function PersonModal({ personId, onClose, nextId, onNext }: Props) {
  const {
    teamDirectory, squads, squadMembers, updateProfileRole, updateProfileLeader, updateProfileFunctions,
    updateProfileJobTitle, setPersonSquads, setProfileActive,
  } = useAppStore()
  const me = useAuthStore((s) => s.user?.id)
  const person = teamDirectory.find((p) => p.id === personId)
  const [title, setTitle] = useState('')
  const [leader, setLeader] = useState('')
  const [squadIds, setSquadIds] = useState<string[]>([])
  const [functions, setFunctions] = useState<UserFunction[]>([])
  const [role, setRole] = useState<UserRole>('member')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!person) return
    setTitle(person.job_title ?? '')
    setLeader(person.leader_id ?? '')
    setSquadIds(squadsOf(person.id, squads, squadMembers).map((q) => q.id))
    setFunctions(person.functions ?? [])
    setRole(person.role)
    // Só ao trocar de pessoa: mudanças vindas do banco não apagam o que está sendo digitado.
  }, [personId])

  const titles = useMemo(
    () => [...new Set(teamDirectory.map((p) => p.job_title).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b)),
    [teamDirectory],
  )

  if (!person) return null
  const p = person
  const isSelf = p.id === me

  async function save() {
    setSaving(true)
    await updateProfileJobTitle(p.id, title)
    if (leader !== (p.leader_id ?? '')) await updateProfileLeader(p.id, leader || null)
    await setPersonSquads(p.id, squadIds)
    if (functions.slice().sort().join() !== (p.functions ?? []).slice().sort().join()) await updateProfileFunctions(p.id, functions)
    if (role !== p.role) await updateProfileRole(p.id, role)
    setSaving(false)
  }

  return (
    <Modal
      open
      title="Editar pessoa"
      onClose={onClose}
      footer={
        <>
          {!isSelf && (
            <button
              type="button"
              className="text-xs mr-auto"
              style={{ color: p.active ? 'var(--color-danger-text)' : 'var(--color-success-text)' }}
              onClick={() => {
                if (p.active && !window.confirm(`Revogar o acesso de ${personName(p)}?`)) return
                setProfileActive(p.id, !p.active)
              }}
            >
              {p.active ? 'Revogar acesso' : 'Reativar acesso'}
            </button>
          )}
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          {nextId && onNext && (
            <Button variant="secondary" disabled={saving} onClick={async () => { await save(); onNext(nextId) }}>Salvar e próxima</Button>
          )}
          <Button disabled={saving} onClick={async () => { await save(); onClose() }}>Salvar</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center gap-3 min-w-0">
          <AvatarStack people={[{ name: personName(p), avatarUrl: p.avatar_url ?? undefined }]} size={40} />
          <div className="min-w-0">
            <p className="text-sm font-medium truncate" style={{ color: 'var(--text-primary)' }}>{personName(p)}</p>
            <p className="text-xs truncate" style={{ color: 'var(--text-tertiary)' }}>{p.email}</p>
          </div>
        </div>
        <Field label="Cargo">
          <Input value={title} maxLength={80} list="oe-job-titles" onChange={(e) => setTitle(e.target.value)} placeholder="Ex: Analista de Implantação Sênior" />
          <datalist id="oe-job-titles">{titles.map((v) => <option key={v} value={v} />)}</datalist>
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Líder" hint="Define o organograma e quem aprova férias e folgas.">
            <SearchableSelect
              value={leader}
              onChange={setLeader}
              options={teamDirectory.filter((l) => l.id !== p.id && (l.active || l.id === p.leader_id)).map((l) => ({ id: l.id, label: personName(l) }))}
              emptyOptionLabel="Sem líder"
              placeholder="Sem líder"
            />
          </Field>
          <Field label="Squads" hint={squads.length === 0 ? 'Crie os squads na aba Squads.' : 'Pode estar em mais de um.'}>
            <MultiSelect values={squadIds} onChange={setSquadIds} options={squads.map((q) => ({ id: q.id, label: q.name }))} placeholder="Sem squad" disabled={squads.length === 0} />
          </Field>
          <Field label="Função no playbook" hint="FDE, Operador etc. Não muda o acesso.">
            <MultiSelect values={functions} onChange={(v) => setFunctions(v as UserFunction[])} options={USER_FUNCTIONS.map((f) => ({ id: f.id, label: f.label }))} placeholder="Nenhuma" />
          </Field>
          <Field label="Papel no Open" hint={isSelf ? 'Você não pode mudar o próprio papel.' : 'Define o acesso no sistema.'}>
            <Select value={role} disabled={isSelf} onChange={(e) => setRole(e.target.value as UserRole)}>
              <option value="member">Membro</option>
              <option value="admin">Admin</option>
            </Select>
          </Field>
        </div>
      </div>
    </Modal>
  )
}
