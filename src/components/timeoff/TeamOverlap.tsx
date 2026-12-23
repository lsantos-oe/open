import { useCallback, useMemo } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { useTimeOffStore } from '@/stores/useTimeOffStore'
import type { TimeOffPeriod } from '@/types/timeOff'
import { fmtDays, isAbsenceKind, isPendingEdit } from '@/utils/timeOff'
import { findOverlaps, teammatesOf } from '@/utils/timeOffOverlap'
import { useTimeOffContext } from './useTimeOffContext'

interface Span { userId: string; startDate: string; endDate: string; periods: TimeOffPeriod[] }

/** Quem do mesmo time estará fora nas mesmas datas. Pedidos em análise só entram para quem pode vê-los (RLS). */
export function useTeamOverlap() {
  const directory = useAppStore((s) => s.teamDirectory)
  const squadMembers = useAppStore((s) => s.squadMembers)
  const { holidays, workdays } = useAppStore((s) => s.settings)
  const absences = useTimeOffStore((s) => s.absences)
  const requests = useTimeOffStore((s) => s.requests)
  const all = useMemo(() => [
    ...absences,
    ...requests.filter((r) => r.status === 'pending' && isAbsenceKind(r.kind) && !isPendingEdit(r)).map((r) => ({ ...r, pending: true })),
  ], [absences, requests])
  return useCallback((span: Span) => {
    const team = teammatesOf(span.userId, directory, squadMembers)
    return { team, list: findOverlaps(span, team, all, holidays, workdays) }
  }, [directory, squadMembers, all, holidays, workdays])
}

/** Só informa: não impede pedir nem aprovar. */
export function TeamOverlap(span: Span) {
  const { day, nameOf } = useTimeOffContext()
  const { team, list } = useTeamOverlap()(span)
  const people = new Set(list.map((o) => o.userId)).size
  return (
    <div className="rounded-[var(--radius-lg)] p-3 text-[13px]" style={{ background: 'var(--surface-subtle)' }} data-testid="team-overlap">
      <p className="font-medium" style={{ color: 'var(--text-primary)' }} title="Quem divide squad com a pessoa ou responde ao mesmo líder">
        Quem mais do time estará fora{people > 0 && ` (${people})`}
      </p>
      {list.length === 0 ? (
        <p className="mt-0.5" style={{ color: 'var(--text-tertiary)' }}>{team.length ? 'Ninguém nessas datas.' : 'Sem squad nem líder em comum com alguém no Open, então não há time para comparar.'}</p>
      ) : (
        <ul className="mt-1.5 space-y-1.5">
          {list.map((o) => (
            <li key={`${o.userId}-${o.from}-${o.pending}`} className="flex flex-wrap justify-between gap-x-3">
              <span className="min-w-0" style={{ color: 'var(--text-primary)' }}>{nameOf(o.userId)} <span style={{ color: 'var(--text-tertiary)' }}>· {o.from === o.to ? day(o.from) : `${day(o.from)} a ${day(o.to)}`}{o.pending && ' · em análise'}</span></span>
              <span style={{ color: 'var(--text-secondary)' }}><strong style={{ color: 'var(--text-primary)' }}>{fmtDays(o.days)}</strong> em comum{o.workdays !== o.days && `, ${o.workdays === 0 ? 'nenhum útil' : `${o.workdays.toLocaleString('pt-BR')} ${o.workdays <= 1 ? 'útil' : 'úteis'}`}`}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
