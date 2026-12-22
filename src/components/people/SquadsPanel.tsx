import { useState } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Badge } from '@/components/ui/Badge'
import { MultiSelect } from '@/components/ui/MultiSelect'
import { AvatarStack } from '@/components/ui/AvatarStack'
import { personName } from '@/utils/orgTree'

/** Squads do playbook de OE: as contas (ligadas na página do cliente) e as pessoas de cada um. */
export function SquadsPanel() {
  const { squads, squadMembers, teamDirectory, clients, createSquad, deleteSquad, setSquadPeople } = useAppStore()
  const isAdmin = useAuthStore((s) => s.profile?.role === 'admin')
  const [name, setName] = useState('')
  return (
    <>
      <div className="space-y-3 mb-4">
        {squads.length === 0 && <p className="text-sm text-[var(--text-tertiary)]">Nenhum squad cadastrado.</p>}
        {squads.map((q) => {
          const count = clients.filter((c) => c.squadId === q.id).length
          const ids = squadMembers.filter((m) => m.squad_id === q.id).map((m) => m.user_id)
          const people = teamDirectory.filter((p) => ids.includes(p.id))
          return (
            <div key={q.id} className="p-4 rounded-[var(--radius-lg)] border border-[var(--border-default)]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Badge>{q.name}</Badge>
                <span className="text-xs text-[var(--text-tertiary)] flex-1 min-w-[140px]">
                  {people.length} {people.length === 1 ? 'pessoa' : 'pessoas'} · {count} {count === 1 ? 'conta' : 'contas'}
                </span>
                {isAdmin && (
                  <div className="w-48">
                    <MultiSelect
                      values={people.map((p) => p.id)}
                      onChange={(v) => setSquadPeople(q.id, v)}
                      options={teamDirectory.filter((p) => p.active || ids.includes(p.id)).map((p) => ({ id: p.id, label: personName(p) }))}
                      placeholder="Escolher pessoas"
                    />
                  </div>
                )}
                {(isAdmin || people.length === 0) && (
                  <Button size="sm" variant="secondary" onClick={() => { if (window.confirm(`Excluir o squad "${q.name}"? As contas e as pessoas ficam sem este squad.`)) deleteSquad(q.id) }}>Excluir</Button>
                )}
              </div>
              {people.length > 0 && (
                <div className="grid gap-2 mt-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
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
            </div>
          )
        })}
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); createSquad(name); setName('') }}>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do squad" />
        <Button size="sm" type="submit" disabled={!name.trim()}>Adicionar</Button>
      </form>
    </>
  )
}
