import type { Phase, PhaseHealth, PhaseSide, PhaseSituation, PhaseStatusInfo } from '@/types'
import { isLate } from './statusCalc'

export const PHASE_HEALTHS: PhaseHealth[] = ['green', 'yellow', 'red']
export const PHASE_SITUATIONS: PhaseSituation[] = ['in_production', 'in_development', 'in_validation', 'waiting_client', 'waiting_third_party', 'out_of_scope']
export const PHASE_SIDES: PhaseSide[] = ['ploomes', 'client', 'third_party']

export const HEALTH_COLOR: Record<PhaseHealth, string> = { green: '#16A34A', yellow: '#D97706', red: '#DC2626' }

/** Dias sem atualizar o status da frente a partir dos quais a tela chama atenção. */
export const STALE_STATUS_DAYS = 14

export function daysSince(iso: string, now = Date.now()): number {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 86_400_000))
}

/** A frente tem algo preenchido (só essas entram em "Status por frente" do report). */
export function hasPhaseStatus(info: PhaseStatusInfo | undefined): boolean {
  return !!info && (!!info.health || !!info.situation || !!info.summary?.trim() || !!info.nextStep?.trim() || !!info.withWhom?.length)
}

export interface HealthSuggestion {
  health: PhaseHealth
  /** Chave de phaseStatus.* com o motivo. */
  reasonKey: 'reasonOverdueMilestone' | 'reasonOverdueTasks' | 'reasonBlocked' | 'reasonOk'
}

/** Cor sugerida pelo plano: vermelho com marco atrasado; amarelo com tarefa atrasada ou bloqueada; senão verde.
 *  É só uma sugestão: quem acompanha a frente decide. */
export function suggestPhaseHealth(phase: Phase, today: string): HealthSuggestion {
  const all = phase.entries.flatMap((e) => [e, ...e.subtasks]).filter((e) => !e.hiddenFromPlan && e.status !== 'done' && !e.actualEnd)
  if (all.some((e) => e.type === 'milestone' && isLate(e, today))) return { health: 'red', reasonKey: 'reasonOverdueMilestone' }
  if (all.some((e) => isLate(e, today))) return { health: 'yellow', reasonKey: 'reasonOverdueTasks' }
  if (all.some((e) => e.status === 'blocked')) return { health: 'yellow', reasonKey: 'reasonBlocked' }
  return { health: 'green', reasonKey: 'reasonOk' }
}
