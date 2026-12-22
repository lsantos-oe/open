import type { DbProfile, DbSquadMember } from '@/types/database'
import type { Client, ClientGroup, Squad } from '@/types'

export interface OrgNode {
  person: DbProfile
  children: OrgNode[]
  /** Liderados diretos e indiretos. */
  total: number
}

export const personName = (p: DbProfile) => p.name || p.email || '—'

/** Organograma pelas lideranças (leader_id), só com quem tem acesso ativo. Se o líder foi revogado, a pessoa sobe para o
 *  próximo líder ativo da linha. Quem não tem líder nem liderados vai para `loose`. */
export function buildOrg(directory: DbProfile[]): { roots: OrgNode[]; loose: DbProfile[] } {
  const byId = new Map(directory.map((p) => [p.id, p]))
  const active = directory.filter((p) => p.active)
  const activeLeader = (p: DbProfile): string | undefined => {
    const seen = new Set([p.id])
    let id = p.leader_id
    while (id && !seen.has(id)) {
      seen.add(id)
      const leader = byId.get(id)
      if (!leader) return undefined
      if (leader.active) return leader.id
      id = leader.leader_id
    }
    return undefined
  }
  const reports = new Map<string, DbProfile[]>()
  const tops: DbProfile[] = []
  for (const p of active) {
    const leader = activeLeader(p)
    if (leader) reports.set(leader, [...(reports.get(leader) ?? []), p])
    else tops.push(p)
  }
  const build = (person: DbProfile): OrgNode => {
    const children = (reports.get(person.id) ?? [])
      .sort((a, b) => personName(a).localeCompare(personName(b)))
      .map(build)
    return { person, children, total: children.reduce((n, c) => n + 1 + c.total, 0) }
  }
  const nodes = tops.sort((a, b) => personName(a).localeCompare(personName(b))).map(build)
  return {
    roots: nodes.filter((n) => n.children.length > 0).sort((a, b) => b.total - a.total),
    loose: nodes.filter((n) => n.children.length === 0).map((n) => n.person),
  }
}

export function squadsOf(userId: string, squads: Squad[], members: DbSquadMember[]): Squad[] {
  return squads.filter((q) => members.some((m) => m.squad_id === q.id && m.user_id === userId))
}

// Do mais alto para o mais baixo. O cargo é texto livre, então vale a primeira palavra (ou abreviação) reconhecida.
const RANKS: RegExp[] = [
  /\b(ceo|cto|coo|cfo|cpo|socio|socia|presidente|vp|diretor|diretora|dir|head)\b/,
  /\b(gerente|ger)\b/,
  /\b(coordenador|coordenadora|coord|supervisor|supervisora)\b/,
  /\b(lider|lead|tech lead)\b/,
  /\b(especialista|espec|esp|principal|staff)\b/,
  /\b(senior|sr)\b/,
  /\b(pleno|plena|pl)\b/,
]
const JUNIOR = /\b(junior|jr)\b/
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
