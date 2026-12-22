import { supabase, supabaseUrl, supabaseAnonKey } from '@/lib/supabase'
import type { PloomesSyncResult } from '@/types/timeOff'

const SESSION_EXPIRED = 'Sua sessão no Open expirou. Saia (menu do avatar → Sair), entre de novo e tente outra vez.'

/** Pede ao servidor do Open para ler férias CLT e DayOff no Ploomes. A chave do Ploomes nunca chega ao navegador. */
export async function syncPloomes(retried = false): Promise<PloomesSyncResult> {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error(SESSION_EXPIRED)
  const res = await fetch(`${supabaseUrl}/functions/v1/ploomes-time-off`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}`, apikey: supabaseAnonKey ?? '' },
  })
  const json = await res.json().catch(() => ({}))
  if (res.status === 401) {
    if (!retried && (await supabase.auth.refreshSession()).data.session) return syncPloomes(true)
    throw new Error(SESSION_EXPIRED)
  }
  if (!res.ok) {
    const fallback = res.status === 404 ? 'A integração com o Ploomes ainda não foi publicada no servidor.' : `Erro ao atualizar do Ploomes (status ${res.status}).`
    throw new Error(typeof json.error === 'string' ? json.error : fallback)
  }
  return json as PloomesSyncResult
}
