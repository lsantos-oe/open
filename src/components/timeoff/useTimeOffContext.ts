import { useCallback, useMemo } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { useTimeOffStore } from '@/stores/useTimeOffStore'
import type { TimeOffRequest } from '@/types/timeOff'
import { formatRetroDate } from '@/utils/retro'
import { AbsenceConflict, findConflicts, isAbsenceKind } from '@/utils/timeOff'

/** Nomes, permissões (as mesmas do banco, só para mostrar ou esconder botões) e tarefas em conflito. */
export function useTimeOffContext() {
  const directory = useAppStore((s) => s.teamDirectory)
  const projects = useAppStore((s) => s.projects)
  const incidents = useAppStore((s) => s.incidents)
  const standaloneTasks = useAppStore((s) => s.standaloneTasks)
  const dateFormat = useAppStore((s) => s.settings.dateFormat)
  const me = useAuthStore((s) => s.user?.id) ?? ''
  const isAdmin = useAuthStore((s) => s.profile?.role === 'admin')
  const decisions = useTimeOffStore((s) => s.decisions)

  const work = useMemo(() => ({ projects, incidents, standaloneTasks }), [projects, incidents, standaloneTasks])
  const day = useCallback((iso: string) => formatRetroDate(iso, dateFormat), [dateFormat])
  const nameOf = useCallback((id?: string) => { const p = directory.find((d) => d.id === id); return p?.name ?? p?.email ?? 'Alguém' }, [directory])
  const canApprove = useCallback((userId: string) => isAdmin || directory.find((d) => d.id === userId)?.leader_id === me, [directory, isAdmin, me])
  const conflictsOf = useCallback(
    (r: Pick<TimeOffRequest, 'userId' | 'kind' | 'startDate' | 'endDate'>): AbsenceConflict[] => (isAbsenceKind(r.kind) ? findConflicts(work, directory, r.userId, r.startDate, r.endDate) : []),
    [work, directory],
  )
  /** "Crédito adicionado pelo líder", como aparece no extrato. */
  const adjustmentLabel = useCallback((r: TimeOffRequest) => {
    const byLeader = directory.find((d) => d.id === r.userId)?.leader_id === r.createdBy
    return `Crédito ${r.amount < 0 ? 'descontado' : 'adicionado'} ${byLeader ? 'pelo líder' : 'por administrador'}`
  }, [directory])
  /** Tarefas da ausência que ninguém decidiu ainda ("manter" conta como decisão). */
  const undecidedOf = useCallback(
    (r: TimeOffRequest) => conflictsOf(r).filter((c) => !decisions.some((d) => d.requestId === r.id && d.entryId === c.entry.id && d.decision === 'keep')),
    [conflictsOf, decisions],
  )
  return { directory, work, me, isAdmin, day, nameOf, canApprove, conflictsOf, undecidedOf, adjustmentLabel }
}
