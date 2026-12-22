import { useMemo, useState } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { Badge } from '@/components/ui/Badge'
import { AvatarStack } from '@/components/ui/AvatarStack'
import { EmptyState } from '@/components/ui/EmptyState'
import { UsersGroupIcon } from '@/components/ui/icons'
import { USER_FUNCTIONS, labelOf } from '@/utils/playbook'
import { OrgNode, buildOrg, personName, squadsOf } from '@/utils/orgTree'
import type { DbProfile } from '@/types/database'

const CARD_WIDTH = 196
const LINE = 'var(--border-strong)'

/** Organograma da área pelas lideranças. Quem lidera outras pessoas vira um ramo; os demais liderados ficam agrupados
 *  num quadro, para a largura caber na tela. `onSelect` (administradores) abre a edição da pessoa. */
export function OrgChart({ onSelect }: { onSelect?: (id: string) => void }) {
  const { teamDirectory, squads, squadMembers } = useAppStore()
  const { roots, loose } = useMemo(() => buildOrg(teamDirectory), [teamDirectory])
  const [squadId, setSquadId] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())

  function toggle(id: string) {
    setCollapsed((s) => { const next = new Set(s); if (!next.delete(id)) next.add(id); return next })
  }

  function card(p: DbProfile, node?: OrgNode) {
    const mine = squadsOf(p.id, squads, squadMembers)
    const dimmed = squadId !== null && !mine.some((q) => q.id === squadId)
    const subtitle = p.job_title || (p.functions ?? []).map((f) => labelOf(USER_FUNCTIONS, f)).join(', ')
    const body = (
      <>
        <AvatarStack people={[{ name: personName(p), avatarUrl: p.avatar_url ?? undefined }]} size={32} />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium truncate" style={{ color: 'var(--text-primary)' }} title={personName(p)}>{personName(p)}</span>
          <span className="block text-[11.5px] leading-snug" style={{ color: 'var(--text-tertiary)', overflowWrap: 'anywhere' }}>{subtitle || 'Cargo não informado'}</span>
          {mine.length > 0 && (
            <span className="flex flex-wrap gap-1 mt-1.5">
              {mine.map((q) => <Badge key={q.id} size="sm" title={q.name}>{q.name}</Badge>)}
            </span>
          )}
        </span>
      </>
    )
    const cls = 'flex items-start gap-2 p-2.5 text-left w-full rounded-[var(--radius-lg)]'
    return (
      <div key={p.id} className="shrink-0 transition-opacity" style={{ width: CARD_WIDTH, opacity: dimmed ? 0.3 : 1 }}>
        <div className="border rounded-[var(--radius-lg)] h-full" style={{ borderColor: 'var(--border-default)', background: 'var(--surface-card)' }}>
          {onSelect
            ? <button type="button" className={`${cls} hover:bg-[var(--surface-subtle)] transition-colors`} onClick={() => onSelect(p.id)} title="Editar pessoa">{body}</button>
            : <div className={cls}>{body}</div>}
          {node && node.children.length > 0 && (
            <button
              type="button"
              aria-expanded={!collapsed.has(p.id)}
              onClick={() => toggle(p.id)}
              className="w-full text-[11.5px] py-1 border-t hover:text-[var(--text-primary)]"
              style={{ borderColor: 'var(--border-default)', color: 'var(--text-tertiary)' }}
            >
              {node.total} {node.total === 1 ? 'pessoa' : 'pessoas'} · {collapsed.has(p.id) ? 'mostrar' : 'recolher'}
            </button>
          )}
        </div>
      </div>
    )
  }

  function tree(node: OrgNode) {
    const leaves = node.children.filter((c) => c.children.length === 0)
    const branches = node.children.filter((c) => c.children.length > 0)
    const columns = branches.length === 0 ? Math.min(leaves.length, 4) : leaves.length > 4 ? 2 : 1
    const groups = [
      ...branches.map((b) => ({ key: b.person.id, el: tree(b) })),
      ...(leaves.length > 0 ? [{
        key: 'leaves',
        el: leaves.length === 1 ? card(leaves[0].person) : (
          <div className="grid gap-2 p-2 rounded-[var(--radius-xl)]" style={{ gridTemplateColumns: `repeat(${columns}, ${CARD_WIDTH}px)`, background: 'var(--surface-subtle)' }}>
            {leaves.map((l) => card(l.person))}
          </div>
        ),
      }] : []),
    ]
    return (
      <div className="flex flex-col items-center">
        {card(node.person, node)}
        {!collapsed.has(node.person.id) && (
          <>
            <div style={{ width: 1, height: 18, background: LINE }} />
            <div className="flex items-start">
              {groups.map((g, i) => (
                <div key={g.key} className="relative flex flex-col items-center px-2">
                  {groups.length > 1 && (
                    <div className="absolute top-0" style={{ height: 1, background: LINE, left: i === 0 ? '50%' : 0, right: i === groups.length - 1 ? '50%' : 0 }} />
                  )}
                  {groups.length > 1 && <div style={{ width: 1, height: 18, background: LINE }} />}
                  {g.el}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    )
  }

  if (roots.length === 0 && loose.length === 0) {
    return <EmptyState icon={<UsersGroupIcon className="w-9 h-9" />} title="Nenhuma pessoa com acesso ativo." />
  }

  return (
    <div>
      {squads.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 mb-3">
          <span className="text-xs mr-1" style={{ color: 'var(--text-tertiary)' }}>Destacar squad</span>
          {[{ id: null, name: 'Todos' }, ...squads].map((q) => (
            <button
              key={q.id ?? 'all'}
              type="button"
              aria-pressed={squadId === q.id}
              onClick={() => setSquadId(q.id)}
              className="px-3 py-1 text-xs font-medium rounded-full max-w-full truncate"
              style={squadId === q.id
                ? { background: 'var(--text-primary)', color: 'var(--surface-page)' }
                : { background: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}
            >
              {q.name}
            </button>
          ))}
        </div>
      )}

      {roots.length > 0 ? (
        <div className="oe-card overflow-x-auto mb-4">
          {/* w-max + mx-auto: centraliza quando cabe e rola a partir da esquerda quando não cabe */}
          <div className="w-max mx-auto p-6 flex items-start gap-10">{roots.map((r) => <div key={r.person.id}>{tree(r)}</div>)}</div>
        </div>
      ) : (
        <p className="oe-card p-6 mb-4 text-sm" style={{ color: 'var(--text-tertiary)' }}>
          O organograma aparece quando as pessoas tiverem líder.{onSelect ? ' Clique em alguém abaixo para definir.' : ''}
        </p>
      )}

      {loose.length > 0 && (
        <section className="oe-card p-6">
          <h2 className="text-sm font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>Sem líder e sem liderados</h2>
          <p className="text-xs mb-4" style={{ color: 'var(--text-tertiary)' }}>
            Ainda fora do organograma.{onSelect ? ' Clique na pessoa para definir o líder.' : ''}
          </p>
          <div className="flex flex-wrap gap-2">{loose.map((p) => card(p))}</div>
        </section>
      )}
    </div>
  )
}
