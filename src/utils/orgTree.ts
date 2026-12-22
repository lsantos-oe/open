import type { DbProfile, DbSquadMember } from '@/types/database'
import type { Squad } from '@/types'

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
