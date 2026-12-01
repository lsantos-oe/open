// Motivos de cancelamento de tarefa (picklist). A chave é o que vai para o banco (entries.cancel_reason);
// o rótulo é só da tela. Acrescentar um motivo novo é só uma linha aqui — o banco não restringe os valores.

export interface CancelReason { key: string; label: string }

export const CANCEL_REASONS: CancelReason[] = [
  { key: 'duplicate', label: 'Duplicada' },
  { key: 'created_by_mistake', label: 'Criada por engano' },
  { key: 'scope_change', label: 'Mudança de escopo' },
  { key: 'client_request', label: 'Pedido do cliente' },
  { key: 'not_needed', label: 'Não é mais necessária' },
  { key: 'replaced', label: 'Substituída por outra tarefa' },
  { key: 'deprioritized', label: 'Despriorizada' },
  { key: 'other', label: 'Outro (detalhar)' },
]

/** Motivo que exige o detalhe por escrito. */
export const CANCEL_REASON_NEEDS_NOTE = 'other'

export function cancelReasonLabel(key: string | undefined): string {
  return CANCEL_REASONS.find((r) => r.key === key)?.label ?? key ?? '—'
}
