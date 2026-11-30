// Preferências da visão Carga que mais de uma tela respeita (a visão Carga e o painel inicial), guardadas no navegador.

export const INCLUDE_BLOCKED_KEY = 'pb-capacity-include-blocked'

/** Tarefas bloqueadas entram na contagem da carga? Padrão: sim. */
export function readIncludeBlocked(): boolean {
  try { return localStorage.getItem(INCLUDE_BLOCKED_KEY) !== '0' } catch { return true }
}

export function saveIncludeBlocked(v: boolean): void {
  try { localStorage.setItem(INCLUDE_BLOCKED_KEY, v ? '1' : '0') } catch { /* sem armazenamento */ }
}
