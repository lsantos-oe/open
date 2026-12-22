import { ReactNode, useLayoutEffect, useMemo, useState } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { AvatarStack } from '@/components/ui/AvatarStack'
import { EmptyState } from '@/components/ui/EmptyState'
import { UsersGroupIcon } from '@/components/ui/icons'
import { USER_FUNCTIONS, labelOf } from '@/utils/playbook'
import { ORG_LEVELS, OrgBand, buildOrg, orgLevel, personName, squadsOf } from '@/utils/orgTree'
import type { DbProfile } from '@/types/database'
import type { Squad } from '@/types'

const MIN_COLUMN = 210
const MAX_COLUMN = 300
const GAP = 20
const LINE = 'var(--border-strong)'
const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, var(--surface-card))`

/** Organograma da área por nível de atuação, com uma cor por nível. Quem está no mesmo nível fica na mesma linha, seja qual for
 *  o líder direto, e a operação se divide por squad. Quando o líder direto não é quem está logo acima, o cartão diz quem é.
 *  As colunas se ajustam à largura e viram blocos empilhados quando não cabem, sem rolagem lateral.
 *  `onSelect` (administradores) abre a edição da pessoa. */
export function OrgChart({ onSelect }: { onSelect?: (id: string) => void }) {
  const { teamDirectory, squads, squadMembers } = useAppStore()
  const { bands, loose, leaders } = useMemo(() => buildOrg(teamDirectory), [teamDirectory])
  const [squadId, setSquadId] = useState<string | null>(null)
  const [width, setWidth] = useState(0)
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    if (!box) return
    setWidth(box.clientWidth)
    const observer = new ResizeObserver(() => setWidth(box.clientWidth))
    observer.observe(box)
    return () => observer.disconnect()
  }, [box])

  function card(p: DbProfile, { above, column }: { above?: OrgBand; column?: Squad } = {}) {
    const mine = squadsOf(p.id, squads, squadMembers)
    const dimmed = squadId !== null && !mine.some((q) => q.id === squadId)
    const title = p.job_title || (p.functions ?? []).map((f) => labelOf(USER_FUNCTIONS, f)).join(', ')
    const shown = mine.filter((q) => q.id !== column?.id).map((q) => q.name.replace(/ /g, '\u00a0'))
    const leader = leaders.get(p.id)
    const showLeader = above && leader && !above.people.some((a) => a.id === leader.id)
    const color = ORG_LEVELS.find((l) => l.id === orgLevel(p.job_title))!.color
    const body = (
      <>
        <AvatarStack people={[{ name: personName(p), avatarUrl: p.avatar_url ?? undefined }]} size={32} />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium truncate" style={{ color: 'var(--text-primary)' }} title={personName(p)}>{personName(p)}</span>
          <span className="block text-[11.5px] leading-snug" style={{ color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>
            {[title.replace(/ (\S{1,3})$/, '\u00a0$1') || 'Cargo não informado', ...shown].join('\u00a0· ')}
          </span>
          {showLeader && <span className="block text-[11.5px] leading-snug truncate" style={{ color: 'var(--text-tertiary)' }}>Líder direto: {personName(leader)}</span>}
        </span>
      </>
    )
    const cls = 'flex items-center gap-2.5 p-2.5 text-left w-full min-w-0 border rounded-[var(--radius-lg)] transition-opacity'
    const style = { background: tint(color, 9), borderColor: tint(color, 32), opacity: dimmed ? 0.3 : 1 }
    return onSelect
      ? <button key={p.id} type="button" className={`${cls} hover:shadow-[var(--shadow-md)]`} style={style} onClick={() => onSelect(p.id)} title="Editar pessoa">{body}</button>
      : <div key={p.id} className={cls} style={style}>{body}</div>
  }

  /** Cada pessoa aparece uma vez, no primeiro squad dela; os outros squads ficam escritos no cartão. */
  function bySquad(people: DbProfile[]): { squad?: Squad; people: DbProfile[] }[] {
    const first = new Map(people.map((p) => [p.id, squadsOf(p.id, squads, squadMembers)[0]?.id]))
    return [...squads, undefined]
      .map((squad) => ({ squad, people: people.filter((p) => first.get(p.id) === squad?.id) }))
      .filter((g) => g.people.length > 0)
  }

  function operation(band: OrgBand, above?: OrgBand): ReactNode {
    const groups = bySquad(band.people)
    const inColumns = groups.length * MIN_COLUMN + (groups.length - 1) * GAP <= width
    const heading = (squad?: Squad) => (groups.length > 1 || squad) && (
      <h3 className="text-xs font-medium mb-2 truncate" style={{ color: 'var(--text-tertiary)', textAlign: inColumns ? 'center' : 'left' }}>{squad?.name ?? 'Sem squad'}</h3>
    )
    if (!inColumns) {
      return (
        <div className="w-full space-y-5">
          {groups.map((g) => (
            <section key={g.squad?.id ?? 'none'}>
              {heading(g.squad)}
              <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${MIN_COLUMN}px), 1fr))` }}>{g.people.map((p) => card(p, { above, column: g.squad }))}</div>
            </section>
          ))}
        </div>
      )
    }
    const last = groups.length - 1
    return (
      <div className="grid w-full justify-center" style={{ gridTemplateColumns: `repeat(${groups.length}, minmax(0, ${MAX_COLUMN + GAP}px))` }}>
        {groups.map((g, i) => (
          <section key={g.squad?.id ?? 'none'} className="relative min-w-0" style={{ paddingTop: above ? 24 : 0, paddingInline: GAP / 2 }}>
            {above && last > 0 && <span className="absolute top-0" style={{ height: 1, background: LINE, left: i === 0 ? '50%' : 0, right: i === last ? '50%' : 0 }} />}
            {above && <span className="absolute top-0 left-1/2" style={{ width: 1, height: 18, background: LINE }} />}
            {heading(g.squad)}
            <div className="space-y-2">{g.people.map((p) => card(p, { above, column: g.squad }))}</div>
          </section>
        ))}
      </div>
    )
  }

  if (bands.length === 0 && loose.length === 0) {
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

      {bands.length > 0 ? (
        <div className="oe-card p-4 sm:p-6 mb-4">
          <ul className="flex flex-wrap gap-x-5 gap-y-1.5 mb-6 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {bands.map(({ level }) => (
              <li key={level.id} className="flex items-center gap-1.5" title={level.hint}>
                <span className="w-3 h-3 rounded-[4px] border" style={{ background: tint(level.color, 30), borderColor: tint(level.color, 60) }} />
                {level.label}
              </li>
            ))}
          </ul>
          <div ref={setBox} className="flex flex-col items-center">
            {width > 0 && bands.map((band, i) => (
              <div key={band.level.id} className="w-full flex flex-col items-center">
                {i > 0 && <div style={{ width: 1, height: 20, background: LINE }} />}
                {band.level.id === 'operation' ? operation(band, bands[i - 1]) : (
                  <div className="flex flex-wrap justify-center gap-3 w-full">
                    {band.people.map((p) => <div key={p.id} className="w-full" style={{ maxWidth: MAX_COLUMN }}>{card(p, { above: bands[i - 1] })}</div>)}
                  </div>
                )}
              </div>
            ))}
          </div>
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
          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${MIN_COLUMN}px), 1fr))` }}>{loose.map((p) => card(p))}</div>
        </section>
      )}
    </div>
  )
}
