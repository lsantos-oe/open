import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAppStore } from '@/store/useAppStore'
import { Button } from '@/components/ui/Button'
import { AvatarStack } from '@/components/ui/AvatarStack'
import { EmptyState } from '@/components/ui/EmptyState'
import { UsersGroupIcon } from '@/components/ui/icons'
import { SquadModal } from './SquadModal'
import { byTitle, groupAccounts, personName } from '@/utils/orgTree'
import type { Squad } from '@/types'

const MAX_ACCOUNTS = 12
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function SquadCard({ squad, onEdit }: { squad: Squad; onEdit: () => void }) {
  const { squadMembers, teamDirectory, clients, clientGroups } = useAppStore()
  const [showAll, setShowAll] = useState(false)
  const ids = squadMembers.filter((m) => m.squad_id === squad.id).map((m) => m.user_id)
  const people = teamDirectory.filter((p) => ids.includes(p.id)).sort(byTitle)
  const accounts = groupAccounts(clients.filter((c) => c.squadId === squad.id), clientGroups).flatMap((g) => g.accounts)
  const visible = showAll || accounts.length <= MAX_ACCOUNTS ? accounts : accounts.slice(0, MAX_ACCOUNTS - 1)
  const groups = groupAccounts(visible, clientGroups)

  return (
    <article className="oe-card p-6 min-w-0">
      <header className="flex items-start gap-3 mb-5">
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold truncate text-[var(--text-primary)]" title={squad.name}>{squad.name}</h3>
          <p className="text-xs mt-0.5 text-[var(--text-tertiary)]">{plural(people.length, 'pessoa', 'pessoas')} · {plural(accounts.length, 'conta', 'contas')}</p>
        </div>
        <Button size="sm" variant="ghost" className="-mr-3 -mt-1" onClick={onEdit} aria-label={`Editar ${squad.name}`}>Editar</Button>
      </header>

      {people.length === 0 ? <p className="text-[13px] text-[var(--text-tertiary)]">Nenhuma pessoa ainda.</p> : (
        <ul className="space-y-2.5">
          {people.map((p) => (
            <li key={p.id} className="flex items-center gap-2.5 min-w-0 text-[13px]">
              <AvatarStack people={[{ name: personName(p), avatarUrl: p.avatar_url ?? undefined }]} size={26} />
              <span className="truncate text-[var(--text-primary)]" title={personName(p)}>{personName(p)}{p.active ? '' : ' (revogado)'}</span>
              {p.job_title && <span className="ml-auto pl-2 truncate text-right text-xs text-[var(--text-tertiary)]" style={{ maxWidth: '50%' }} title={p.job_title}>{p.job_title}</span>}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-5 pt-5 border-t border-[var(--border-default)]">
        {accounts.length === 0 ? <p className="text-[13px] text-[var(--text-tertiary)]">Nenhuma conta ainda.</p> : (
          <div className="space-y-4 text-[13px]">
            {groups.map((g) => (
              <section key={g.id}>
                {(g.name || groups.length > 1) && <h4 className="text-xs mb-1.5 truncate text-[var(--text-tertiary)]" title={g.name}>{g.name ?? 'Sem grupo'}</h4>}
                <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                  {g.accounts.map((c) => (
                    <li key={c.id} className="min-w-0">
                      <Link to={`/wallet/${c.id}`} className="block truncate text-[var(--text-primary)] hover:underline" title={c.name}>{c.name}</Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {visible.length < accounts.length && (
              <button type="button" className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)]" onClick={() => setShowAll(true)}>Mais {accounts.length - visible.length} contas</button>
            )}
          </div>
        )}
      </div>
    </article>
  )
}

/** Squads do playbook de OE: as pessoas e as contas de cada um. Criar, editar e excluir ficam na janela do squad. */
export function SquadsPanel() {
  const squads = useAppStore((s) => s.squads)
  const [editing, setEditing] = useState<string | null>(null) // id, ou 'new'
  const squad = squads.find((q) => q.id === editing)

  return (
    <>
      <div className="flex items-center gap-3 mb-4">
        <p className="flex-1 text-[13px] text-[var(--text-tertiary)]">As carteiras do time: quem cuida de quais contas.</p>
        <Button size="sm" onClick={() => setEditing('new')}>+ Squad</Button>
      </div>
      {squads.length === 0
        ? <EmptyState icon={<UsersGroupIcon className="w-9 h-9" />} title="Nenhum squad ainda." />
        : <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">{squads.map((q) => <SquadCard key={q.id} squad={q} onEdit={() => setEditing(q.id)} />)}</div>}
      {(squad || editing === 'new') && <SquadModal key={editing} squad={squad} onClose={() => setEditing(null)} />}
    </>
  )
}
