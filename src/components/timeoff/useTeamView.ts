import { useCallback, useMemo } from 'react'
import { create } from 'zustand'
import { useTimeOffContext } from './useTimeOffContext'

export type TeamView = 'leader' | 'admin'
const KEY = 'open:time-off-view'
const saved = (): TeamView => { try { return localStorage.getItem(KEY) === 'leader' ? 'leader' : 'admin' } catch { return 'admin' } }

const useViewStore = create<{ view: TeamView; setView: (view: TeamView) => void }>((set) => ({
  view: saved(),
  setView: (view) => { try { localStorage.setItem(KEY, view) } catch { /* só não lembra na próxima vez */ } set({ view }) },
}))

/** Quem é administrador e também lidera alterna entre ver todos e ver só a própria equipe, como um líder comum.
 *  Só muda o que Minha equipe mostra; a permissão continua a de administrador. */
export function useTeamView() {
  const { directory, me, isAdmin, canApprove } = useTimeOffContext()
  const { view, setView } = useViewStore()
  const canSwitch = isAdmin && directory.some((p) => p.active && p.leader_id === me)
  const asLeader = canSwitch && view === 'leader'

  /** Liderados diretos e indiretos. */
  const team = useMemo(() => {
    const out = new Set<string>()
    const queue = [me]
    while (queue.length) {
      const leader = queue.pop()
      for (const p of directory) if (p.leader_id === leader && p.id !== me && !out.has(p.id)) { out.add(p.id); queue.push(p.id) }
    }
    return out
  }, [directory, me])

  const inView = useCallback((userId: string) => !asLeader || team.has(userId), [asLeader, team])
  /** Na visão de líder, só os liderados diretos, como para qualquer líder. */
  const actsOn = useCallback(
    (userId: string) => (asLeader ? directory.find((p) => p.id === userId)?.leader_id === me : canApprove(userId)),
    [asLeader, directory, me, canApprove],
  )
  return { canSwitch, view: asLeader ? 'leader' as const : 'admin' as const, setView, asLeader, inView, actsOn }
}
