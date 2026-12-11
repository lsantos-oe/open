import i18n from '@/i18n'
import type { Client, ClientGroup, Project } from '@/types'

/** Máximo de nomes de cliente escritos no cabeçalho antes de virar "+N". */
const MAX_NAMES = 3

/** O que o cabeçalho do report mostra como cliente. Um projeto pode ter vários:
 *  — todos num mesmo grupo de clientes → "Nome do grupo · N clientes";
 *  — senão os nomes, até 3, e "+N" para o resto;
 *  — sem cliente ligado → o texto antigo do projeto (`project.client`), se houver. */
export function projectClientLabel(project: Pick<Project, 'clientIds' | 'client'>, clients: Client[], groups: ClientGroup[]): string {
  const ids = [...new Set(project.clientIds ?? [])]
  const names = ids.map((id) => clients.find((c) => c.id === id)?.name).filter((n): n is string => !!n)
  if (names.length === 0) return project.client ?? ''
  if (ids.length >= 2) {
    const group = groups.find((g) => ids.every((id) => g.clientIds.includes(id)))
    if (group) return `${group.name} · ${i18n.t('report.clientsCount', { count: ids.length })}`
  }
  if (names.length <= MAX_NAMES) return names.join(', ')
  return `${names.slice(0, MAX_NAMES).join(', ')} +${names.length - MAX_NAMES}`
}
