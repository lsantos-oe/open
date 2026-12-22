import { useState } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Chip } from '@/components/ui/Chip'
import { AvatarStack } from '@/components/ui/AvatarStack'
import { SquadModal } from './SquadModal'
import { personName } from '@/utils/orgTree'

const LABEL = 'text-xs font-medium mb-2 text-[var(--text-tertiary)]'

/** Squads do playbook de OE: as pessoas e as contas de cada um. */
export function SquadsPanel() {
  const { squads, squadMembers, teamDirectory, clients, createSquad, deleteSquad } = useAppStore()
  const isAdmin = useAuthStore((s) => s.profile?.role === 'admin')
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const editingSquad = squads.find((q) => q.id === editing)

  async function add() {
    const id = await createSquad(name)
    if (!id) return
    setName('')
    setEditing(id)
  }

  return (
    <>
      <div className="space-y-3 mb-4">
        {squads.length === 0 && <p className="text-sm text-[var(--text-tertiary)]">Nenhum squad cadastrado.</p>}
        {squads.map((q) => {
          const ids = squadMembers.filter((m) => m.squad_id === q.id).map((m) => m.user_id)
          const people = teamDirectory.filter((p) => ids.includes(p.id))
          const accounts = clients.filter((c) => c.squadId === q.id)
          return (
            <div key={q.id} className="p-4 rounded-[var(--radius-lg)] border border-[var(--border-default)]">
              <div className="flex items-center gap-2 mb-4">
                <h3 className="text-sm font-semibold truncate flex-1 text-[var(--text-primary)]" title={q.name}>{q.name}</h3>
                <Button size="sm" variant="secondary" onClick={() => setEditing(q.id)}>Editar</Button>
                {(isAdmin || people.length === 0) && (
                  <Button size="sm" variant="secondary" onClick={() => { if (window.confirm(`Excluir o squad "${q.name}"? As contas e as pessoas ficam sem este squad.`)) deleteSquad(q.id) }}>Excluir</Button>
                )}
              </div>
              <p className={LABEL}>Pessoas ({people.length})</p>
              {people.length === 0 ? <p className="text-[13px] text-[var(--text-tertiary)]">Nenhuma pessoa.</p> : (
                <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
                  {people.map((p) => (
                    <div key={p.id} className="flex items-center gap-2 min-w-0">
                      <AvatarStack people={[{ name: personName(p), avatarUrl: p.avatar_url ?? undefined }]} size={28} />
                      <div className="min-w-0">
                        <p className="text-[13px] truncate text-[var(--text-primary)]" title={personName(p)}>{personName(p)}{p.active ? '' : ' (revogado)'}</p>
                        {p.job_title && <p className="text-[11.5px] truncate text-[var(--text-tertiary)]" title={p.job_title}>{p.job_title}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <p className={`${LABEL} mt-4`}>Contas ({accounts.length})</p>
              {accounts.length === 0 ? <p className="text-[13px] text-[var(--text-tertiary)]">Nenhuma conta.</p> : (
                <div className="flex flex-wrap gap-1.5">{accounts.map((c) => <Chip key={c.id} to={`/wallet/${c.id}`}>{c.name}</Chip>)}</div>
              )}
            </div>
          )
        })}
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); add() }}>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do squad" />
        <Button size="sm" type="submit" disabled={!name.trim()}>Adicionar</Button>
      </form>
      {editingSquad && <SquadModal key={editingSquad.id} squad={editingSquad} onClose={() => setEditing(null)} />}
    </>
  )
}
