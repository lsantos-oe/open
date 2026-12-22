import { ReactNode, useLayoutEffect, useMemo, useState } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { AvatarStack } from '@/components/ui/AvatarStack'
import { EmptyState } from '@/components/ui/EmptyState'
import { UsersGroupIcon } from '@/components/ui/icons'
import { USER_FUNCTIONS, labelOf } from '@/utils/playbook'
import { OrgNode, buildOrg, personName, squadsOf } from '@/utils/orgTree'
import type { DbProfile } from '@/types/database'

const MIN_COLUMN = 176
const MAX_COLUMN = 248
const GAP = 16
const RAIL = 14
const LINE = 'var(--border-strong)'

/** Organograma da área pelas lideranças. Os liderados diretos do topo ficam lado a lado, um por coluna, e o time de cada um
 *  desce em lista embaixo. Se as colunas não cabem na largura, quem não lidera ninguém se junta numa coluna só; se ainda não
 *  couber, tudo vira lista. Assim nunca há rolagem lateral. `onSelect` (administradores) abre a edição da pessoa. */
export function OrgChart({ onSelect }: { onSelect?: (id: string) => void }) {
  const { teamDirectory, squads, squadMembers } = useAppStore()
  const { roots, loose } = useMemo(() => buildOrg(teamDirectory), [teamDirectory])
  const [squadId, setSquadId] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [width, setWidth] = useState(0)
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    if (!box) return
    setWidth(box.clientWidth)
    const observer = new ResizeObserver(() => setWidth(box.clientWidth))
    observer.observe(box)
    return () => observer.disconnect()
  }, [box])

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
          <span className="block text-[11.5px] leading-snug" style={{ color: 'var(--text-tertiary)', overflowWrap: 'anywhere' }}>
            {[subtitle || 'Cargo não informado', ...mine.map((q) => q.name.replace(/ /g, '\u00a0'))].join('\u00a0· ')}
          </span>
        </span>
      </>
    )
    const cls = 'flex items-center gap-2.5 p-2.5 text-left w-full rounded-[var(--radius-lg)]'
    return (
      <div key={p.id} className="w-full min-w-0 transition-opacity" style={{ opacity: dimmed ? 0.3 : 1 }}>
        <div className="border rounded-[var(--radius-lg)] overflow-hidden" style={{ borderColor: 'var(--border-default)', background: 'var(--surface-card)' }}>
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

  /** Lista vertical ligada por um trilho à esquerda, com os subtimes recuados. */
  function list(nodes: OrgNode[]): ReactNode {
    return (
      <ul style={{ paddingLeft: RAIL * 2 }}>
        {nodes.map((n, i) => (
          <li key={n.person.id} className="relative pt-2">
            <span className="absolute top-0" style={{ left: -RAIL, width: RAIL, height: 34, borderLeft: `1px solid ${LINE}`, borderBottom: `1px solid ${LINE}`, borderBottomLeftRadius: 6 }} />
            {i < nodes.length - 1 && <span className="absolute top-0 bottom-0" style={{ left: -RAIL, width: 1, background: LINE }} />}
            {branch(n)}
          </li>
        ))}
      </ul>
    )
  }

  function branch(n: OrgNode): ReactNode {
    return <>{card(n.person, n)}{n.children.length > 0 && !collapsed.has(n.person.id) && list(n.children)}</>
  }

  function tree(root: OrgNode) {
    const fits = (columns: number) => columns * MIN_COLUMN + (columns - 1) * GAP <= width
    const leaves = root.children.filter((c) => c.children.length === 0)
    const branches = root.children.filter((c) => c.children.length > 0)
    const columns: OrgNode[][] | null = fits(root.children.length)
      ? root.children.map((c) => [c])
      : branches.length > 0 && leaves.length > 1 && fits(branches.length + 1) ? [...branches.map((b) => [b]), leaves] : null
    if (!columns) return <div style={{ maxWidth: 440 }}>{branch(root)}</div>
    const last = columns.length - 1
    // Coluna com várias pessoas: a linha desce pelo trilho da lista, e não pelo meio, para ninguém parecer líder dos demais.
    const anchor = (i: number) => (columns[i].length > 1 ? `${RAIL}px` : '50%')
    return (
      <div className="flex flex-col items-center">
        <div className="w-full" style={{ maxWidth: MAX_COLUMN }}>{card(root.person, root)}</div>
        {!collapsed.has(root.person.id) && (
          <>
            <div style={{ width: 1, height: 18, background: LINE }} />
            <div className="grid w-full justify-center" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, ${MAX_COLUMN + GAP}px))` }}>
              {columns.map((nodes, i) => (
                <div key={nodes[0].person.id} className="relative min-w-0" style={{ paddingTop: 18, paddingInline: GAP / 2 }}>
                  {last > 0 && (
                    <span className="absolute top-0" style={{ height: 1, background: LINE, left: i === 0 ? anchor(i) : 0, right: i === last ? `calc(100% - ${anchor(i)})` : 0 }} />
                  )}
                  <span className="absolute top-0" style={{ width: 1, height: 18, background: LINE, left: anchor(i) }} />
                  {nodes.length > 1 ? <div style={{ marginLeft: -GAP / 2 }}>{list(nodes)}</div> : branch(nodes[0])}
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
        <div className="oe-card p-4 sm:p-6 mb-4">
          <div ref={setBox} className="space-y-10">{width > 0 && roots.map((r) => <div key={r.person.id}>{tree(r)}</div>)}</div>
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
          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${MIN_COLUMN}px, 1fr))` }}>{loose.map((p) => card(p))}</div>
        </section>
      )}
    </div>
  )
}
