// Vocabulário e regras do playbook de OE (dez/2026) usados pelas telas.
import type {
  ClientSlot, ModelSituation, ProjectCycle, RequestChannel, RequestType, ServiceFormat, Workdays,
} from '@/types'
import type { DbProfile, UserFunction } from '@/types/database'
import { parseISO } from 'date-fns'
import { parseHolidays, workdaysBetween } from './businessDays'

export const USER_FUNCTIONS: { id: UserFunction; label: string }[] = [
  { id: 'fde', label: 'FDE' },
  { id: 'fde_operador', label: 'FDE Operador' },
  { id: 'dev', label: 'Dev' },
  { id: 'coordenacao', label: 'Coordenação' },
  { id: 'diretoria', label: 'Diretoria' },
]

export const SERVICE_FORMATS: { id: ServiceFormat; label: string; hint: string }[] = [
  { id: 'dupla_ciclo', label: 'Dupla em ciclo de projeto', hint: 'FDE e FDE Operador construindo escopo em ciclos' },
  { id: 'fde_sustentacao', label: 'FDE em sustentação', hint: 'Contas estratégicas ou complexas sem ciclo aberto' },
  { id: 'operador_sustentacao', label: 'FDE Operador em sustentação', hint: 'Contas de menor complexidade e operação estável' },
  { id: 'fora_modelo', label: 'Fora do modelo', hint: 'Conta ainda no jeito antigo (transição de 2027)' },
]

export const SLOTS: { id: ClientSlot; label: string; value: number }[] = [
  { id: '1/3', label: '1/3 de FDE', value: 1 / 3 },
  { id: '2/3', label: '2/3 de FDE', value: 2 / 3 },
  { id: '1', label: '1 FDE inteiro', value: 1 },
]

export const MODEL_SITUATIONS: { id: ModelSituation; label: string }[] = [
  { id: 'fora_modelo', label: 'Fora do modelo' },
  { id: 'em_diagnostico', label: 'Em diagnóstico de conta' },
  { id: 'no_modelo', label: 'No modelo' },
]

export const REQUEST_TYPES: { id: RequestType; label: string; hint: string }[] = [
  { id: 'incidente', label: 'Incidente', hint: 'Algo que funcionava deixou de funcionar' },
  { id: 'ajuste', label: 'Ajuste', hint: 'Mudança pequena no que já existe, sem impacto em processo' },
  { id: 'evolucao', label: 'Evolução', hint: 'Algo novo, que muda processo ou exige integração ou desenvolvimento: vai para o FDE' },
]

export const REQUEST_CATEGORIES: string[] = [
  'Automação',
  'Integração',
  'Permissões e acessos',
  'Dados e importação',
  'Configuração de funil e campos',
  'Documentos e propostas',
  'Relatórios e metas',
  'Erro de produto',
  'Dúvida de uso e treinamento',
]

export const REQUEST_CHANNELS: { id: RequestChannel; label: string }[] = [
  { id: 'email', label: 'E-mail' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'reuniao', label: 'Reunião' },
  { id: 'slack', label: 'Slack' },
  { id: 'telefone', label: 'Telefone' },
  { id: 'outro', label: 'Outro' },
]

/** Etiquetas padrão da documentação da conta (playbook 9.2). */
export const DOC_TAG_SUGGESTIONS = ['Funcional', 'Mudança', 'Decisão']

export function labelOf<T extends string>(list: { id: T; label: string }[], id: T | undefined): string {
  return list.find((x) => x.id === id)?.label ?? '—'
}

export function hasFunction(p: DbProfile, fn: UserFunction): boolean {
  return (p.functions ?? []).includes(fn)
}

/** Ciclo atual do projeto: o em andamento; senão o planejado mais próximo; senão o último encerrado. */
export function currentCycle(cycles: ProjectCycle[], projectId: string): ProjectCycle | undefined {
  const mine = cycles.filter((c) => c.projectId === projectId).sort((a, b) => a.number - b.number)
  return mine.find((c) => c.status === 'in_progress') ?? mine.find((c) => c.status === 'planned') ?? mine[mine.length - 1]
}

/** "Dia X de N" do ciclo, em dias úteis. X fica entre 0 (antes de começar) e N+ (depois do fim). */
export function cycleDay(cycle: ProjectCycle, today: string, holidays: string[], workdays: Workdays): { day: number; total: number } {
  const h = parseHolidays(holidays)
  const total = workdaysBetween(parseISO(cycle.startDate), parseISO(cycle.endDate), h, workdays) + 1
  if (today < cycle.startDate) return { day: 0, total }
  const day = workdaysBetween(parseISO(cycle.startDate), parseISO(today), h, workdays) + 1
  return { day, total }
}

/** Datas de uma tarefa (início/fim ou data única). */
export function entryRange(e: { plannedStart?: string; plannedEnd?: string; plannedDate?: string }): { from?: string; to?: string } {
  return { from: e.plannedStart ?? e.plannedDate, to: e.plannedEnd ?? e.plannedDate }
}

/** A tarefa cabe na janela do ciclo? Sem datas, cabe. */
export function entryFitsCycle(e: { plannedStart?: string; plannedEnd?: string; plannedDate?: string }, cycle: ProjectCycle): boolean {
  const { from, to } = entryRange(e)
  if (from && from < cycle.startDate) return false
  if (to && to > cycle.endDate) return false
  return true
}
