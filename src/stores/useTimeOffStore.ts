import { create } from 'zustand'
import { supabase } from '@/lib/supabase'
import { useToastStore } from '@/stores/useToastStore'
import { useAppStore } from '@/store/useAppStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { syncPloomes } from '@/utils/ploomesSync'
import { effectiveKind } from '@/utils/timeOff'
import type {
  PloomesSyncResult, TaskDecisionKind, TimeOffAbsence, TimeOffBalance, TimeOffClt, TimeOffInput, TimeOffLedgerRow, TimeOffPreview, TimeOffRequest, TimeOffRules, TimeOffTaskDecision,
} from '@/types/timeOff'

/* eslint-disable @typescript-eslint/no-explicit-any */

interface TimeOffStore {
  requests: TimeOffRequest[]
  ledger: TimeOffLedgerRow[]
  /** Uma entrada por pessoa que o usuário pode ver (ele, os liderados diretos e indiretos; admin, todos). */
  balances: Record<string, TimeOffBalance>
  /** Saldo CLT lido do Ploomes, de quem o usuário pode ver. */
  clt: Record<string, TimeOffClt>
  decisions: TimeOffTaskDecision[]
  /** Ausências aprovadas do time inteiro (só quem e quando), de 60 dias atrás a um ano à frente. */
  absences: TimeOffAbsence[]
  rules: TimeOffRules | null
  loaded: boolean
  loading: boolean
  error: string | null
  load: () => Promise<void>
  loadRules: () => Promise<void>
  saveRules: (rules: TimeOffRules) => Promise<boolean>
  preview: (input: TimeOffInput) => Promise<{ data?: TimeOffPreview; error?: string }>
  /** Devolve o id do pedido, ou null se o banco recusou (a mensagem já foi mostrada). */
  submit: (input: TimeOffInput) => Promise<string | null>
  /** Muda um pedido. Devolve o id que passa a valer (ou a esperar aprovação), ou null se o banco recusou. */
  edit: (id: string, input: TimeOffInput) => Promise<string | null>
  /** Um por linha, em ordem. Devolve, para cada um, null (entrou) ou a mensagem do banco. */
  submitMany: (inputs: TimeOffInput[]) => Promise<(string | null)[]>
  decide: (id: string, approve: boolean, note?: string) => Promise<boolean>
  cancel: (id: string, note?: string) => Promise<boolean>
  /** Lê o Ploomes no servidor e recarrega. Devolve null se falhou (a mensagem já foi mostrada). */
  syncFromPloomes: () => Promise<PloomesSyncResult | null>
  recordDecision: (requestId: string, entry: { id: string; name: string }, decision: TaskDecisionKind, detail?: string) => Promise<boolean>
}

const toast = (message: string, kind?: 'success' | 'info') => useToastStore.getState().addToast(message, kind)

function toRequest(r: any): TimeOffRequest {
  const request: TimeOffRequest = {
    id: r.id, userId: r.user_id, kind: r.kind, startDate: r.start_date, endDate: r.end_date,
    periods: r.periods ?? [], amount: Number(r.amount), breakdown: r.breakdown ?? [],
    clientId: r.client_id ?? undefined, projectId: r.project_id ?? undefined, description: r.description ?? undefined,
    status: r.status, replaces: r.replaces, source: r.source ?? 'open', createdBy: r.created_by ?? undefined, createdAt: r.created_at,
    decidedBy: r.decided_by ?? undefined, decidedAt: r.decided_at ?? undefined, decisionNote: r.decision_note ?? undefined,
    cancelledBy: r.cancelled_by ?? undefined, cancelledAt: r.cancelled_at ?? undefined, cancelNote: r.cancel_note ?? undefined,
  }
  return { ...request, kind: effectiveKind(request) }
}

/** O PostgREST devolve no máximo 1.000 linhas por vez. */
async function fetchAll(page: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: { message: string } | null }>): Promise<any[]> {
  const size = 1000
  const out: any[] = []
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1)
    if (error) throw new Error(error.message)
    out.push(...(data ?? []))
    if ((data ?? []).length < size) return out
  }
}

export const NO_REASON = 'Sem justificativa'

const submitArgs = (input: TimeOffInput) => ({
  p_user: input.userId, p_kind: input.kind, p_start: input.startDate, p_end: input.endDate, p_periods: input.periods,
  p_amount: input.amount ?? null, p_client: input.clientId || null, p_project: input.projectId || null, // o banco pede um texto no ajuste; na tela, a justificativa é opcional
  p_description: input.description?.trim() || (input.kind === 'adjustment' ? NO_REASON : null),
})
const rpcSubmit = (input: TimeOffInput) => supabase.rpc('time_off_submit', submitArgs(input))

const isoIn = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)

export const useTimeOffStore = create<TimeOffStore>((set, get) => ({
  requests: [], ledger: [], balances: {}, clt: {}, decisions: [], absences: [], rules: null,
  loaded: false, loading: false, error: null,

  // Em sequência de propósito (ver App.tsx): chamadas simultâneas disputam a trava de sessão do gotrue-js.
  async load() {
    if (get().loading) return
    set({ loading: true, error: null })
    try {
      const balances = await supabase.rpc('time_off_balances')
      if (balances.error) throw new Error(balances.error.message)
      const requests = await fetchAll((a, b) => supabase.from('time_off_requests').select('*').order('start_date', { ascending: false }).order('id').range(a, b))
      const ledger = await fetchAll((a, b) => supabase.from('time_off_ledger').select('*').order('id', { ascending: false }).range(a, b))
      // sem a migração do Ploomes, a página continua funcionando sem o saldo CLT
      const clt = await supabase.from('time_off_clt').select('*')
      const decisions = await fetchAll((a, b) => supabase.from('time_off_task_decisions').select('*').order('request_id').order('entry_id').range(a, b))
      const absences = await supabase.rpc('time_off_absences', { p_from: isoIn(-60), p_to: isoIn(730) })
      if (absences.error) throw new Error(absences.error.message)
      set({
        balances: Object.fromEntries(((balances.data ?? []) as any[]).map((b) => [b.user_id, { available: Number(b.available), planned: Number(b.planned), pending: Number(b.pending) }])),
        clt: Object.fromEntries(((clt.data ?? []) as any[]).map((c) => [c.user_id, { balance: Number(c.balance), expiresOn: c.expires_on ?? undefined, soldDays: c.sold_days ?? undefined, soldBefore: c.sold_before ?? undefined, period14: c.period14 ?? undefined, period14Start: c.period14_start ?? undefined, period14End: c.period14_end ?? undefined, syncedAt: c.synced_at }])),
        requests: requests.map(toRequest),
        ledger: ledger.map((l) => ({
          id: l.id, userId: l.user_id, requestId: l.request_id, amount: Number(l.amount), effectiveDate: l.effective_date,
          isReversal: l.is_reversal, createdBy: l.created_by ?? undefined, createdAt: l.created_at,
        })),
        decisions: decisions.map((d) => ({
          requestId: d.request_id, entryId: d.entry_id, entryName: d.entry_name, decision: d.decision, detail: d.detail ?? undefined,
          decidedBy: d.decided_by ?? undefined, decidedAt: d.decided_at,
        })),
        absences: ((absences.data ?? []) as any[]).map((a) => ({ userId: a.user_id, startDate: a.start_date, endDate: a.end_date, periods: a.periods ?? [] })),
        loaded: true,
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao carregar'
      if (get().loaded) toast(message)
      else set({ error: message })
    } finally {
      set({ loading: false })
    }
  },

  async loadRules() {
    const { data, error } = await supabase.from('time_off_rules').select('*').single()
    if (error) { toast(error.message); return }
    const r = data as any
    set({
      rules: {
        holidayMult: Number(r.holiday_mult), sundayMult: Number(r.sunday_mult), saturdayMult: Number(r.saturday_mult),
        weekdayMult: Number(r.weekday_mult), birthdayDays: Number(r.birthday_days), negativeLimit: Number(r.negative_limit),
      },
    })
  },

  async saveRules(rules) {
    const { data, error } = await supabase.from('time_off_rules').update({
      holiday_mult: rules.holidayMult, sunday_mult: rules.sundayMult, saturday_mult: rules.saturdayMult, weekday_mult: rules.weekdayMult,
      birthday_days: rules.birthdayDays, negative_limit: rules.negativeLimit,
      updated_by: useAuthStore.getState().user?.id ?? null, updated_at: new Date().toISOString(),
    }).eq('id', true).select('id')
    if (error || !data?.length) { toast(error?.message ?? 'Apenas administradores podem mudar as regras.'); return false }
    set({ rules })
    toast('Regras salvas', 'success')
    return true
  },

  async preview(input) {
    const { data, error } = await supabase.rpc('time_off_preview', {
      p_user: input.userId, p_kind: input.kind, p_start: input.startDate, p_end: input.endDate, p_periods: input.periods,
    })
    if (error) return { error: error.message }
    return { data: data as TimeOffPreview }
  },

  async submit(input) {
    const { data, error } = await rpcSubmit(input)
    if (error) { toast(error.message); return null }
    await get().load()
    return data as string
  },

  async edit(id, input) {
    const { p_user: _user, ...args } = submitArgs(input)
    const { data, error } = await supabase.rpc('time_off_edit', { p_request: id, ...args })
    if (error) { toast(error.message); return null }
    await get().load()
    return data as string
  },

  async submitMany(inputs) {
    const out: (string | null)[] = []
    for (const input of inputs) {
      const { error } = await rpcSubmit(input)
      out.push(error ? error.message : null)
    }
    await get().load()
    return out
  },

  async decide(id, approve, note) {
    const { error } = await supabase.rpc('time_off_decide', { p_request: id, p_approve: approve, p_note: note ?? null })
    if (error) toast(error.message)
    // recarrega também no erro: outra pessoa pode ter decidido antes
    await get().load()
    return !error
  },

  async cancel(id, note) {
    const { error } = await supabase.rpc('time_off_cancel', { p_request: id, p_note: note ?? null })
    if (error) toast(error.message)
    await get().load()
    return !error
  },

  async syncFromPloomes() {
    try {
      const result = await syncPloomes()
      await Promise.all([get().load(), useAppStore.getState().loadTeamDirectory()])
      return result
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Erro ao atualizar do Ploomes')
      return null
    }
  },

  async recordDecision(requestId, entry, decision, detail) {
    const now = new Date().toISOString()
    const me = useAuthStore.getState().user?.id
    const { error } = await supabase.from('time_off_task_decisions').upsert({
      request_id: requestId, entry_id: entry.id, entry_name: entry.name, decision, detail: detail ?? null, decided_by: me, decided_at: now,
    })
    if (error) { toast(error.message); return false }
    set((s) => ({
      decisions: [
        ...s.decisions.filter((d) => !(d.requestId === requestId && d.entryId === entry.id)),
        { requestId, entryId: entry.id, entryName: entry.name, decision, detail, decidedBy: me, decidedAt: now },
      ],
    }))
    return true
  },
}))
