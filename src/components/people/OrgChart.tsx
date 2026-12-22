import { Fragment, ReactNode, useLayoutEffect, useMemo, useState } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { AvatarStack } from '@/components/ui/AvatarStack'
import { ViewToggle } from '@/components/ui/ViewToggle'
import { EmptyState } from '@/components/ui/EmptyState'
import { UsersGroupIcon } from '@/components/ui/icons'
import { USER_FUNCTIONS, labelOf } from '@/utils/playbook'
import { ORG_LEVELS, OrgBand, buildOrg, orgLevel, personName, squadsOf } from '@/utils/orgTree'
import type { DbProfile } from '@/types/database'
import type { Squad } from '@/types'

const MIN_COLUMN = 210
const MAX_COLUMN = 300
const GAP = 20
const MIN_BRANCH = 184
const MAX_BRANCH = 256
const RAIL = 14
const LINE = 'var(--border-strong)'
const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, var(--surface-card))`

/** Organograma da área em duas visões, com uma cor por nível de atuação.
 *  Operação: quem está no mesmo nível fica na mesma linha, seja qual for o líder direto, e a operação se divide por squad.
 *  Quando o líder direto não é quem está logo acima, o cartão diz quem é.
 *  Lideranças: a cadeia de quem lidera quem. A altura segue o nível, então um analista que responde à diretoria fica na linha
 *  dos analistas, e não na da coordenação. Squads não aparecem nela.
 *  As duas se ajustam à largura, sem rolagem lateral. `onSelect` (administradores) abre a edição da pessoa. */
export function OrgChart({ onSelect }: { onSelect?: (id: string) => void }) {
  const { teamDirectory, squads, squadMembers } = useAppStore()
  const { bands, loose, leaders } = useMemo(() => buildOrg(teamDirectory), [teamDirectory])
  const [squadId, setSquadId] = useState<string | null>(null)
  const [view, setView] = useState<'operation' | 'leadership'>('operation')
  const [width, setWidth] = useState(0)
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    if (!box) return
    setWidth(box.clientWidth)
    const observer = new ResizeObserver(() => setWidth(box.clientWidth))
    observer.observe(box)
    return () => observer.disconnect()
  }, [box])

  const everyone = bands.flatMap((b) => b.people)
  const reportsOf = (p: DbProfile) => everyone.filter((q) => leaders.get(q.id)?.id === p.id)
  const countBelow = (p: DbProfile): number => reportsOf(p).reduce((n, q) => n + 1 + countBelow(q), 0)

  function card(p: DbProfile, { above, column, chain }: { above?: OrgBand; column?: Squad; chain?: boolean } = {}) {
    const mine = squadsOf(p.id, squads, squadMembers)
    const dimmed = !chain && squadId !== null && !mine.some((q) => q.id === squadId)
    const title = p.job_title || (p.functions ?? []).map((f) => labelOf(USER_FUNCTIONS, f)).join(', ')
    const shown = (chain ? [] : mine).filter((q) => q.id !== column?.id).map((q) => q.name.replace(/ /g, '\u00a0'))
    const leader = leaders.get(p.id)
    const showLeader = above && leader && !above.people.some((a) => a.id === leader.id)
    const direct = chain ? reportsOf(p).length : 0
    const total = chain ? countBelow(p) : 0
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
          {direct > 0 && (
            <span className="block text-[11.5px] leading-snug" style={{ color: 'var(--text-tertiary)' }}>
              Lidera {direct} {direct === 1 ? 'pessoa' : 'pessoas'}{total > direct ? `\u00a0· ${total} no total` : ''}
            </span>
          )}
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

  /** Liderados em lista, ligados por um trilho à esquerda; o time de cada um desce recuado. */
  function chainList(people: DbProfile[]): ReactNode {
    return (
      <ul style={{ paddingLeft: RAIL * 2 }}>
        {people.map((p, i) => (
          <li key={p.id} className="relative pt-2">
            <span className="absolute top-0" style={{ left: -RAIL, width: RAIL, height: 34, borderLeft: `1px solid ${LINE}`, borderBottom: `1px solid ${LINE}`, borderBottomLeftRadius: 6 }} />
            {i < people.length - 1 && <span className="absolute top-0 bottom-0" style={{ left: -RAIL, width: 1, background: LINE }} />}
            {chainBranch(p)}
          </li>
        ))}
      </ul>
    )
  }

  function chainBranch(p: DbProfile): ReactNode {
    const team = reportsOf(p)
    return <>{card(p, { chain: true })}{team.length > 0 && chainList(team)}</>
  }

  function leadership(root: DbProfile): ReactNode {
    const reports = reportsOf(root)
    const fits = (n: number) => n * (MIN_BRANCH + GAP) <= width
    const levelOf = (p: DbProfile) => ORG_LEVELS.findIndex((l) => l.id === orgLevel(p.job_title))
    const alone = reports.filter((p) => reportsOf(p).length === 0 && orgLevel(p.job_title) === 'operation')
    const heads = reports.filter((p) => !alone.includes(p))
    const columns = fits(reports.length) ? reports.map((p) => [p])
      : alone.length > 1 && heads.length > 0 && fits(heads.length + 1) ? [...heads.map((p) => [p]), alone] : null
    if (!columns) return <div className="mx-auto" style={{ maxWidth: 440 }}>{chainBranch(root)}</div>

    // Uma linha por nível presente entre os liderados diretos: a linha de ligação se alonga até o nível de cada um.
    const levels = [...new Set(reports.map(levelOf))].sort((a, b) => a - b)
    const lastRow = levels.length
    const last = columns.length - 1
    const anchor = (i: number) => (columns[i].length > 1 ? `${RAIL}px` : '50%')
    return (
      <div className="flex flex-col items-center">
        <div className="w-full" style={{ maxWidth: MAX_COLUMN }}>{card(root, { chain: true })}</div>
        <div style={{ width: 1, height: 18, background: LINE }} />
        <div className="grid w-full justify-center" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, ${MAX_BRANCH + GAP}px))`, gridTemplateRows: `18px repeat(${lastRow}, auto)` }}>
          {columns.map((people, i) => {
            const row = levels.indexOf(levelOf(people[0])) + 1
            const team = people.length === 1 ? reportsOf(people[0]) : []
            const column = i + 1
            const pad = { paddingInline: GAP / 2 }
            const drop = <span className="absolute inset-y-0" style={{ width: 1, background: LINE, left: anchor(i) }} />
            return (
              <Fragment key={people[0].id}>
                <div className="relative" style={{ gridColumn: column, gridRow: `1 / ${row + 1}` }}>
                  {last > 0 && <span className="absolute top-0" style={{ height: 1, background: LINE, left: i === 0 ? anchor(i) : 0, right: i === last ? `calc(100% - ${anchor(i)})` : 0 }} />}
                  {drop}
                </div>
                {people.length > 1 ? (
                  <div className="min-w-0" style={{ gridColumn: column, gridRow: row + 1, paddingRight: GAP / 2 }}>{chainList(people)}</div>
                ) : (
                  <div className="min-w-0 flex flex-col" style={{ gridColumn: column, gridRow: row + 1, ...pad }}>
                    {/* o mesmo recuo do primeiro item de uma lista, para alinhar com os liderados das outras colunas */}
                    {row > 1 && <span style={{ width: 1, height: 8, marginLeft: '50%', background: LINE }} />}
                    {row === lastRow ? chainBranch(people[0]) : (
                      <>
                        {card(people[0], { chain: true })}
                        {team.length > 0 && <span className="flex-1" style={{ width: 1, marginLeft: RAIL, background: LINE }} />}
                      </>
                    )}
                  </div>
                )}
                {row < lastRow && team.length > 0 && (
                  <div className="min-w-0" style={{ gridColumn: column, gridRow: `${row + 2} / ${lastRow + 2}`, ...pad }}>{chainList(team)}</div>
                )}
              </Fragment>
            )
          })}
        </div>
      </div>
    )
  }

  if (bands.length === 0 && loose.length === 0) {
    return <EmptyState icon={<UsersGroupIcon className="w-9 h-9" />} title="Nenhuma pessoa com acesso ativo." />
  }

  return (
    <div>
      {bands.length > 0 ? (
        <div className="oe-card p-4 sm:p-6 mb-4">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 mb-4">
            <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {bands.map(({ level }) => (
              <li key={level.id} className="flex items-center gap-1.5" title={level.hint}>
                <span className="w-3 h-3 rounded-[4px] border" style={{ background: tint(level.color, 30), borderColor: tint(level.color, 60) }} />
                {level.label}
              </li>
            ))}
          </ul>
          <ViewToggle value={view} onChange={setView} options={[{ value: 'operation', label: 'Operação' }, { value: 'leadership', label: 'Lideranças' }]} />
          </div>
          {view === 'operation' && squads.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 mb-6">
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
          <div ref={setBox} className="flex flex-col items-center">
            {width > 0 && view === 'leadership' && (
              <div className="w-full space-y-10">{everyone.filter((p) => !leaders.has(p.id)).map((p) => <div key={p.id}>{leadership(p)}</div>)}</div>
            )}
            {width > 0 && view === 'operation' && bands.map((band, i) => (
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
          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${MIN_COLUMN}px), 1fr))` }}>{loose.map((p) => card(p, { chain: view === 'leadership' }))}</div>
        </section>
      )}
    </div>
  )
}
