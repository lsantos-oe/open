import type { DbProfile, DbSquadMember } from '@/types/database'
import type { Client, ClientGroup, Squad } from '@/types'

export const personName = (p: DbProfile) => p.name || p.email || '—'

export const ORG_LEVELS = [
  { id: 'strategy', label: 'Estratégia', hint: 'Diretoria', color: 'var(--oe-primary)' },
  { id: 'management', label: 'Gestão', hint: 'Gerência e coordenação', color: 'var(--type-np)' },
  { id: 'supervision', label: 'Supervisão', hint: 'Supervisores e líderes de time', color: 'var(--color-success-text)' },
  { id: 'operation', label: 'Operação', hint: 'Especialistas, analistas e desenvolvedores', color: 'var(--type-nc)' },
] as const
export type OrgLevel = (typeof ORG_LEVELS)[number]
export interface OrgBand { level: OrgLevel; people: DbProfile[] }

/** Organograma por nível de atuação, dado pelo cargo, e não por quem responde a quem: quem lidera alguém sem ter cargo de
 *  liderança fica com os pares. Só entra quem tem acesso ativo. Se o líder foi revogado, vale o próximo líder ativo da linha.
 *  Quem não tem líder nem liderados vai para `loose`. */
export function buildOrg(directory: DbProfile[]): { bands: OrgBand[]; loose: DbProfile[]; leaders: Map<string, DbProfile> } {
  const byId = new Map(directory.map((p) => [p.id, p]))
  const active = directory.filter((p) => p.active)
  const activeLeader = (p: DbProfile): DbProfile | undefined => {
    const seen = new Set([p.id])
    let id = p.leader_id
    while (id && !seen.has(id)) {
      seen.add(id)
      const leader = byId.get(id)
      if (!leader || leader.active) return leader
      id = leader.leader_id
    }
    return undefined
  }
  const leaders = new Map<string, DbProfile>()
  for (const p of active) {
    const leader = activeLeader(p)
    if (leader) leaders.set(p.id, leader)
  }
  const leading = new Set([...leaders.values()].map((l) => l.id))
  const placed = active.filter((p) => leaders.has(p.id) || leading.has(p.id)).sort(byTitle)
  return {
    bands: ORG_LEVELS.map((level) => ({ level, people: placed.filter((p) => orgLevel(p.job_title) === level.id) })).filter((b) => b.people.length > 0),
    loose: active.filter((p) => !leaders.has(p.id) && !leading.has(p.id)).sort(byTitle),
    leaders,
  }
}

export function squadsOf(userId: string, squads: Squad[], members: DbSquadMember[]): Squad[] {
  return squads.filter((q) => members.some((m) => m.squad_id === q.id && m.user_id === userId))
}

// Do mais alto para o mais baixo. O cargo é texto livre, então vale a primeira palavra (ou abreviação) reconhecida.
// I, II e III valem como júnior, pleno e sênior.
const RANKS: RegExp[] = [
  /\b(ceo|cto|coo|cfo|cpo|socio|socia|presidente|vp|diretor|diretora|dir|head)\b/,
  /\b(gerente|ger)\b/,
  /\b(coordenador|coordenadora|coord)\b/,
  /\b(supervisor|supervisora|lider|lead)\b/,
  /\b(especialista|espec|esp|principal|staff)\b/,
  /\b(senior|sr|iii|3)\b/,
  /\b(pleno|plena|pl|ii|2)\b/,
]
const JUNIOR = /\b(junior|jr|i|1)\b/
const TRAINEE = /\b(estagiario|estagiaria|estagio|trainee|aprendiz|auxiliar|assistente)\b/

/** Posição do cargo na hierarquia: menor vem primeiro. Cargo sem nível fica entre pleno e júnior; sem cargo, no fim. */
export function titleRank(title?: string | null): number {
  const t = (title ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
  if (!t) return RANKS.length + 3
  if (TRAINEE.test(t)) return RANKS.length + 2
  const rank = RANKS.findIndex((r) => r.test(t))
  if (rank >= 0) return rank
  return RANKS.length + (JUNIOR.test(t) ? 1 : 0)
}

export function orgLevel(title?: string | null): OrgLevel['id'] {
  const rank = titleRank(title)
  return rank === 0 ? 'strategy' : rank <= 2 ? 'management' : rank === 3 ? 'supervision' : 'operation'
}

/** Por cargo; no mesmo nível, junta os cargos iguais e depois segue o nome. */
export const byTitle = (a: DbProfile, b: DbProfile): number =>
  titleRank(a.job_title) - titleRank(b.job_title)
  || (a.job_title ?? '').localeCompare(b.job_title ?? '', 'pt-BR')
  || personName(a).localeCompare(personName(b), 'pt-BR')

export interface AccountGroup { id: string; name?: string; accounts: Client[] }

/** Contas por grupo econômico (o primeiro, se a conta estiver em vários), em ordem alfabética; as sem grupo no fim, sem nome. */
export function groupAccounts(accounts: Client[], groups: ClientGroup[]): AccountGroup[] {
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'pt-BR')
  const placed = new Set<string>()
  const out: AccountGroup[] = []
  for (const g of [...groups].sort(byName)) {
    const mine = accounts.filter((c) => !placed.has(c.id) && g.clientIds.includes(c.id)).sort(byName)
    mine.forEach((c) => placed.add(c.id))
    if (mine.length > 0) out.push({ id: g.id, name: g.name, accounts: mine })
  }
  const loose = accounts.filter((c) => !placed.has(c.id)).sort(byName)
  return loose.length > 0 ? [...out, { id: 'loose', accounts: loose }] : out
}
