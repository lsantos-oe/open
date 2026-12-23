// Edge Function: lê férias CLT, DayOff e cargo no Ploomes e atualiza o Open. Só administradores chamam.
//
// SÓ LEITURA NO PLOOMES: toda chamada passa por ploomesGet, que só faz GET. Não acrescente escrita aqui.
// A User-Key é de administrador e o perfil dos usuários guarda tokens de outras integrações: peça sempre os campos pelo
// FieldId, nunca OtherProperties inteiro, e não devolva nem registre em log a resposta do Ploomes.
//
// Saldo: perfil do usuário. Férias e DayOff: funil "Adm | Organização de férias/dayoff" (a pessoa é o responsável do card).
// Cargo: o cargo do usuário (Role). Só preenche quem está sem cargo no Open; o que foi escrito no Open nunca é trocado.
// A ligação com o Open é pelo e-mail. Quem grava no banco é time_off_ploomes_apply (tudo ou nada).
//
// Secret: PLOOMES_USER_KEY. SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY já vêm do ambiente.
// Deploy: supabase functions deploy ploomes-time-off   (verify_jwt = true, ver config.toml)

import { createClient } from 'npm:@supabase/supabase-js@2.104.1'

const PIPELINE = 30001450
const CONFIRMED_STAGES = [30008455, 30008453, 30008454] // Aguardando Início, Férias, Retorno. Antes disso, ainda em análise.
const LOST = 3
const DEAL = { start: 30026332, end: 30026333, type: 30026368, rest: 30026334, sold: 30026335 }
const USER = { balance: 30026533, expires: 30026532, periods14: 30027252 }
const HISTORY_DAYS = 365
const PAGE = 200

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

class PloomesError extends Error {}

interface Prop { FieldId: number; IntegerValue: number | null; DateTimeValue: string | null; ObjectValueName: string | null }
interface PloomesUser { Id: number; Email: string | null; Role: { Name: string | null } | null; OtherProperties: Prop[] }
interface PloomesDeal { Id: number; OwnerId: number | null; StageId: number; OtherProperties: Prop[] }

async function ploomesGet<T>(path: string, params: Record<string, string>): Promise<T[]> {
  const out: T[] = []
  for (let skip = 0; ; skip += PAGE) {
    const url = new URL(`https://api2.ploomes.com/${path}`)
    for (const [k, v] of Object.entries({ ...params, $orderby: 'Id', $top: String(PAGE), $skip: String(skip) })) url.searchParams.set(k, v)
    const res = await fetch(url, { method: 'GET', headers: { 'User-Key': Deno.env.get('PLOOMES_USER_KEY')! }, signal: AbortSignal.timeout(30_000) })
    if (res.status === 401 || res.status === 403) throw new PloomesError('O Ploomes recusou a chave. Confira o secret PLOOMES_USER_KEY.')
    if (res.status === 429) throw new PloomesError('O Ploomes limitou as consultas. Tente de novo em um minuto.')
    if (!res.ok) throw new PloomesError(`O Ploomes respondeu com erro (status ${res.status}).`)
    const rows = (await res.json()).value as T[]
    out.push(...rows)
    if (rows.length < PAGE) return out
  }
}

const props = (ids: number[]) => `OtherProperties($filter=${ids.map((i) => `FieldId eq ${i}`).join(' or ')};$select=FieldId,IntegerValue,DateTimeValue,ObjectValueName)`
const prop = (row: { OtherProperties: Prop[] }, id: number) => row.OtherProperties.find((p) => p.FieldId === id)
const dateOf = (row: { OtherProperties: Prop[] }, id: number) => prop(row, id)?.DateTimeValue?.slice(0, 10) ?? null
/** Um ano antes: as férias do ciclo atual começam depois desse dia. */
const yearBefore = (iso: string) => `${Number(iso.slice(0, 4)) - 1}${iso.slice(4) === '-02-29' ? '-02-28' : iso.slice(4)}`
const isoDay = (offset: number) => new Date(Date.now() - 3 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10) // dia em São Paulo

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
  const { data: { user } } = await asUser.auth.getUser()
  if (!user) return json({ error: 'Sessão expirada. Faça login novamente.' }, 401)

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: people, error: peopleError } = await admin.from('profiles').select('id, name, email, role, job_title').eq('active', true)
  if (peopleError) return json({ error: peopleError.message }, 500)
  if (!people.some((p) => p.id === user.id && p.role === 'admin')) return json({ error: 'Apenas administradores podem atualizar do Ploomes.' }, 403)
  if (!Deno.env.get('PLOOMES_USER_KEY')) return json({ error: 'Falta salvar a chave do Ploomes no servidor (secret PLOOMES_USER_KEY).' }, 503)

  try {
    const from = isoDay(-HISTORY_DAYS)
    const today = isoDay(0)
    const users = await ploomesGet<PloomesUser>('Users', { $filter: 'Suspended eq false', $select: 'Id,Email', $expand: `Role($select=Name),${props(Object.values(USER))}` })
    const deals = await ploomesGet<PloomesDeal>('Deals', {
      $filter: `PipelineId eq ${PIPELINE} and StatusId ne ${LOST}`, // tudo: os dias vendidos somam também os ciclos anteriores
      $select: 'Id,OwnerId,StageId', $expand: props(Object.values(DEAL)),
    })

    const byEmail = new Map(users.filter((u) => u.Email).map((u) => [u.Email!.trim().toLowerCase(), u]))
    const openIdOf = new Map<number, string>()
    const vacations = new Map<number, { start: string; end: string; rest: number; sold: number }[]>()
    for (const d of deals) {
      const start = dateOf(d, DEAL.start)
      const end = dateOf(d, DEAL.end)
      if (!d.OwnerId || !start || !end || !CONFIRMED_STAGES.includes(d.StageId) || !/^férias/i.test(prop(d, DEAL.type)?.ObjectValueName ?? '')) continue
      vacations.set(d.OwnerId, [...(vacations.get(d.OwnerId) ?? []), { start, end, rest: prop(d, DEAL.rest)?.IntegerValue ?? 0, sold: prop(d, DEAL.sold)?.IntegerValue ?? 0 }])
    }
    /** Dias vendidos e período de 14 dias no ciclo que termina no vencimento. Sem vencimento, não dá para saber o ciclo. */
    const cycleOf = (u: PloomesUser) => {
      const expires = dateOf(u, USER.expires)
      if (!expires) return {}
      const since = yearBefore(expires)
      const all = vacations.get(u.Id) ?? []
      const sum = (list: typeof all) => list.reduce((n, v) => n + v.sold, 0)
      const now = all.filter((v) => v.start > since)
      const long = now.filter((v) => v.rest >= 14).sort((a, b) => a.start.localeCompare(b.start))[0]
      // o contador do perfil é o do DP; os cards dão as datas
      return {
        sold_days: sum(now), sold_before: sum(all.filter((v) => v.start <= since)),
        period14: !!long || (prop(u, USER.periods14)?.IntegerValue ?? 0) > 0, period14_start: long?.start ?? null, period14_end: long?.end ?? null,
      }
    }
    const balances: ({ user_id: string; balance: number; expires_on: string | null } & ReturnType<typeof cycleOf>)[] = []
    const notFound: string[] = []
    const noBalance: string[] = []
    const newTitles: { id: string; name: string; title: string }[] = []
    const titlesKept: { name: string; open: string; ploomes: string }[] = []
    const noTitle: string[] = []
    for (const p of people) {
      const label = p.name || p.email || 'Sem nome'
      const u = p.email ? byEmail.get(p.email.trim().toLowerCase()) : undefined
      if (!u) { notFound.push(label); continue }
      openIdOf.set(u.Id, p.id)
      const title = u.Role?.Name?.trim().slice(0, 80)
      if (title && !p.job_title) newTitles.push({ id: p.id, name: label, title })
      else if (title && title.toLowerCase() !== p.job_title.trim().toLowerCase()) titlesKept.push({ name: label, open: p.job_title, ploomes: title })
      else if (!title && !p.job_title) noTitle.push(label)
      const balance = prop(u, USER.balance)?.IntegerValue
      if (balance == null) noBalance.push(label)
      else balances.push({ user_id: p.id, balance, expires_on: dateOf(u, USER.expires), ...cycleOf(u) })
    }

    const items = []
    let invalid = 0
    for (const d of deals) {
      const userId = d.OwnerId ? openIdOf.get(d.OwnerId) : undefined
      if (!userId) continue // não usa o Open
      const start = dateOf(d, DEAL.start)
      const end = dateOf(d, DEAL.end)
      const type = prop(d, DEAL.type)?.ObjectValueName ?? ''
      const kind = /^dayoff/i.test(type) ? 'day_off' : /^férias/i.test(type) ? 'clt_vacation' : null
      if (!start || !end || end < start || !kind) { invalid++; continue }
      if (end < from) continue // histórico
      const confirmed = CONFIRMED_STAGES.includes(d.StageId)
      if (!confirmed && end < today) continue // pedido que passou sem ninguém decidir
      items.push({ external_id: d.Id, user_id: userId, kind, start_date: start, end_date: end, status: confirmed ? 'approved' : 'pending' })
    }

    const { data, error } = await admin.rpc('time_off_ploomes_apply', { p_from: from, p_people: balances, p_items: items })
    if (error) return json({ error: error.message }, 500)
    const titlesFilled: { name: string; title: string }[] = []
    for (const t of newTitles) {
      const { data: rows, error: titleError } = await admin.from('profiles').update({ job_title: t.title }).eq('id', t.id).is('job_title', null).select('id')
      if (titleError) return json({ error: `Férias atualizadas, mas os cargos não: ${titleError.message}` }, 500)
      if (rows.length > 0) titlesFilled.push({ name: t.name, title: t.title })
    }
    return json({ ...data, titlesFilled, titlesKept, noTitle: noTitle.sort(), balances: balances.length, notFound: notFound.sort(), noBalance: noBalance.sort(), invalid })
  } catch (e) {
    if (e instanceof PloomesError) return json({ error: e.message }, 502)
    console.error('[ploomes-time-off]', e instanceof Error ? e.message : 'erro')
    return json({ error: 'Não foi possível ler o Ploomes agora. Nada foi alterado.' }, 502)
  }
})
