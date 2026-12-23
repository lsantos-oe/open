import { useEffect, useMemo, useState } from 'react'
import { eachDayOfInterval, format, parseISO } from 'date-fns'
import { useAppStore } from '@/store/useAppStore'
import { NO_REASON, useTimeOffStore } from '@/stores/useTimeOffStore'
import { useToastStore } from '@/stores/useToastStore'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Field, Input, Textarea } from '@/components/ui/Input'
import { DateField, DateRangeField } from '@/components/ui/DatePicker'
import { SearchableSelect } from '@/components/ui/SearchableSelect'
import type { TimeOffKind, TimeOffPeriod, TimeOffPreview, TimeOffRequest } from '@/types/timeOff'
import { DAY_LABEL, effectiveKind, fmtDays, fmtSigned, isAbsenceKind, KIND_LABEL, kindLabel, PERIOD_LABEL } from '@/utils/timeOff'
import { dayKind } from '@/utils/timeOffBulk'
import { localTodayISO } from '@/utils/closeOut'
import { ConflictList } from './ConflictList'
import { TeamOverlap } from './TeamOverlap'
import { useTeamView } from './useTeamView'
import { useTimeOffContext } from './useTimeOffContext'

const HELP: Record<TimeOffKind, string> = {
  extra: 'Trabalho feito ou previsto fora do normal: noite de dia útil, sábado, domingo ou feriado. Depois de aprovado e quando a data chegar, vira crédito.',
  day_off: 'Meio período ou dias inteiros, descontados dos créditos.',
  credit_vacation: 'Vários dias seguidos, descontados dos créditos. Só os dias úteis descontam.',
  clt_vacation: 'Pedidas pelo processo do DP, no Ploomes.',
  adjustment: 'Soma ou desconta dias direto, com a justificativa no extrato (saldo inicial, prêmio, aniversário, correção).',
}

function Pills<T extends string>({ value, options, onToggle }: { value: T[]; options: { id: T; label: string }[]; onToggle: (id: T) => void }) {
  return (
    <div className="flex gap-2 flex-wrap">
      {options.map((o) => {
        const on = value.includes(o.id)
        return (
          <button key={o.id} type="button" aria-pressed={on} onClick={() => onToggle(o.id)} className="px-3.5 py-1.5 rounded-full text-[13px] font-medium transition-colors"
            style={{ background: on ? 'var(--text-primary)' : 'var(--surface-subtle)', color: on ? 'var(--surface-page)' : 'var(--text-secondary)' }}>
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

interface Props {
  /** Pessoa do pedido. Vazio = quem lança escolhe (só entre quem pode aprovar). */
  userId?: string
  initialKind?: TimeOffKind
  onClose: () => void
  onCreated: (id: string) => void
  onSimulate?: (userId: string) => void
  /** Muda este pedido em vez de criar outro. */
  editing?: TimeOffRequest
}

export function NewRequestModal({ userId: givenUser, initialKind = 'day_off', onClose, onCreated, onSimulate, editing }: Props) {
  const fixedUser = editing?.userId ?? givenUser
  const { directory, me, day, nameOf, canApprove, conflictsOf } = useTimeOffContext()
  const { actsOn } = useTeamView()
  const { preview, submit, edit, requests, decisions, rules, loadRules } = useTimeOffStore()
  const clients = useAppStore((s) => s.clients)
  const projects = useAppStore((s) => s.projects)
  const { holidays, holidayNames, workdays } = useAppStore((s) => s.settings)
  const [userId, setUserId] = useState(fixedUser ?? '')
  const [kind, setKind] = useState<TimeOffKind>(editing?.kind ?? initialKind)
  const [start, setStart] = useState(editing?.startDate ?? '')
  const [end, setEnd] = useState(editing?.endDate ?? '')
  const [periods, setPeriods] = useState<TimeOffPeriod[]>(editing ? editing.periods : initialKind === 'extra' ? [] : ['morning', 'afternoon'])
  const [clientId, setClientId] = useState(editing?.clientId ?? '')
  const [projectId, setProjectId] = useState(editing?.projectId ?? '')
  const [description, setDescription] = useState(editing?.description === NO_REASON ? '' : editing?.description ?? '')
  const [days, setDays] = useState(editing?.kind === 'adjustment' ? String(Math.abs(editing.amount)) : '')
  const [sign, setSign] = useState<'add' | 'sub'>(editing?.kind === 'adjustment' && editing.amount < 0 ? 'sub' : 'add')
  const [result, setResult] = useState<{ key: string; data?: TimeOffPreview; error?: string }>({ key: '' })
  const [saving, setSaving] = useState(false)

  useEffect(() => { if (!rules) void loadRules() }, [rules, loadRules])

  const approver = !!userId && canApprove(userId)
  // Lançado por quem aprova já nasce aprovado; folga e férias do próprio administrador continuam como pedido
  const direct = approver && (!!editing || userId !== me || kind === 'adjustment' || kind === 'extra')
  const kinds: TimeOffKind[] = editing ? (isAbsenceKind(editing.kind) ? ['day_off', 'credit_vacation'] : [editing.kind])
    : ['day_off', 'extra', 'credit_vacation', ...(approver ? ['adjustment' as const] : [])]

  const realEnd = kind === 'adjustment' ? start : end || start
  const needsPeriods = kind === 'extra' || kind === 'day_off'
  const ready = !!userId && !!start && realEnd >= start && (!needsPeriods || periods.length > 0)
  const finalKind = ready ? effectiveKind({ kind, source: 'open', startDate: start, endDate: realEnd, periods }) : kind
  const key = JSON.stringify([userId, kind, start, realEnd, periods])

  useEffect(() => {
    if (kind === 'adjustment' || !ready) return
    let stale = false
    const t = setTimeout(async () => {
      const r = await preview({ userId, kind, startDate: start, endDate: realEnd, periods })
      if (!stale) setResult({ key, ...r })
    }, 300)
    return () => { stale = true; clearTimeout(t) }
  }, [key, ready]) // eslint-disable-line react-hooks/exhaustive-deps

  const current = ready && result.key === key ? result : undefined
  const conflicts = useMemo(() => (ready && isAbsenceKind(kind) ? conflictsOf({ userId, kind, startDate: start, endDate: realEnd }) : []), [ready, kind, userId, start, realEnd, conflictsOf])

  const amount = (sign === 'sub' ? -1 : 1) * Number(days)
  const needsReason = kind === 'extra'
  // o que já está aprovado e volta para o saldo quando a mudança entrar
  const today = localTodayISO()
  const base = editing?.status === 'approved' ? editing : editing?.replaces ? requests.find((r) => r.id === editing.replaces && r.status === 'approved') : undefined
  const back = !base || (base.kind === 'extra' && base.endDate > today && base.endDate > realEnd) ? 0 : base.amount
  const overLimit = !!current?.data && current.data.amount < 0 && current.data.after - back < -current.data.negativeLimit
  const canSave = !saving && !!userId && (!needsReason || !!description.trim())
    && (kind === 'adjustment' ? !!start && Number(days) > 0 : !!current?.data && !overLimit)

  function changeKind(k: TimeOffKind) {
    setKind(k)
    setPeriods(k === 'extra' ? (!start ? [] : dayKind(start, holidays, workdays) === 'weekday' ? ['night'] : ['morning', 'afternoon']) : ['morning', 'afternoon'])
    if (k === 'adjustment' && !start) setStart(localTodayISO())
  }

  /** Já mostra a soma ao escolher a data: noite em dia útil, dia inteiro nos demais. A pessoa pode mudar. */
  function suggestPeriods(iso: string) {
    if (kind === 'extra' && periods.length === 0 && iso) setPeriods(dayKind(iso, holidays, workdays) === 'weekday' ? ['night'] : ['morning', 'afternoon'])
  }

  async function save() {
    setSaving(true)
    const input = {
      userId, kind: finalKind, startDate: start, endDate: realEnd, periods: kind === 'adjustment' ? [] : periods,
      amount: kind === 'adjustment' ? amount : undefined,
      clientId: kind === 'extra' ? clientId : undefined, projectId: kind === 'extra' ? projectId : undefined, description,
    }
    if (editing) {
      const id = await edit(editing.id, input)
      setSaving(false)
      if (!id) return
      useToastStore.getState().addToast(editing.status === 'pending' ? 'Pedido alterado. Continua em análise' : direct ? 'Alteração feita e já aprovada' : 'Alteração enviada para aprovação', 'success')
      onCreated(id)
      return
    }
    const id = await submit(input)
    // Sem a migração 20261223, o extra do próprio administrador nasce como pedido: aprova em seguida
    const pending = !!id && useTimeOffStore.getState().requests.find((r) => r.id === id)?.status === 'pending'
    const approved = direct && (!pending || await useTimeOffStore.getState().decide(id, true))
    setSaving(false)
    if (!id) return
    useToastStore.getState().addToast(approved ? 'Lançamento feito e já aprovado' : 'Pedido enviado para aprovação', 'success')
    onCreated(id)
  }

  const inRange = ready ? holidays.filter((h) => h >= start && h <= realEnd) : []
  const dayOffShape = periods.length === 2 ? 'full' : periods[0]
  const workdaysSkipped = kind === 'extra' && ready
    ? eachDayOfInterval({ start: parseISO(start), end: parseISO(realEnd) }).filter((d) => dayKind(format(d, 'yyyy-MM-dd'), holidays, workdays) === 'weekday').length : 0
  const clientProjects = projects.filter((p) => !clientId || p.clientIds.includes(clientId))

  return (
    <Modal
      open title={editing ? `Editar ${kindLabel(editing)}${editing.userId === me ? '' : `: ${nameOf(editing.userId)}`}` : fixedUser && fixedUser !== me ? `Lançar para ${nameOf(fixedUser)}` : fixedUser ? 'Novo pedido' : 'Lançar para a equipe'} onClose={onClose}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button onClick={save} disabled={!canSave}>{saving ? 'Enviando...' : editing && (direct || editing.status === 'pending') ? 'Salvar' : direct ? 'Lançar' : 'Pedir aprovação'}</Button>
      </>}
    >
      <div className="space-y-4">
        {editing && editing.status === 'approved' && !approver && (
          <p className="rounded-[var(--radius-lg)] px-3 py-2 text-[12.5px]" style={{ background: 'var(--badge-amber-bg)', color: 'var(--text-primary)' }}>
            O líder precisa aprovar a mudança. Até lá, continua valendo o que já foi aprovado.
          </p>
        )}
        {editing && decisions.some((d) => d.requestId === editing.id && d.decision !== 'keep') && (
          <p className="rounded-[var(--radius-lg)] px-3 py-2 text-[12.5px]" style={{ background: 'var(--badge-amber-bg)', color: 'var(--text-primary)' }}>
            Tarefas já adiadas ou passadas por causa deste pedido não voltam sozinhas.
          </p>
        )}
        {!fixedUser && (
          <Field label="Pessoa" required>
            <SearchableSelect value={userId} onChange={(id) => { setUserId(id); if (kind === 'adjustment' && !canApprove(id)) changeKind('day_off') }} placeholder="Escolha a pessoa"
              options={directory.filter((p) => p.active && actsOn(p.id)).map((p) => ({ id: p.id, label: `${p.name ?? p.email ?? '—'}${p.id === me ? ' (você)' : ''}` }))} />
          </Field>
        )}
        <Field label="Tipo">
          <Pills value={[kind]} options={kinds.map((k) => ({ id: k, label: KIND_LABEL[k] }))} onToggle={changeKind} />
          <p className="text-[12px] pt-1" style={{ color: 'var(--text-tertiary)' }}>{HELP[kind]}</p>
          {!editing && (kind === 'day_off' || kind === 'credit_vacation') && (
            <p className="mt-2 rounded-[var(--radius-lg)] px-3 py-2 text-[12.5px]" style={{ background: 'var(--badge-amber-bg)', color: 'var(--text-secondary)' }}>
              <strong style={{ color: 'var(--text-primary)' }}>Férias CLT</strong> não são pedidas aqui: siga o processo do DP, no Ploomes. Depois elas aparecem no Open.{onSimulate && userId && <> <button type="button" className="underline font-medium" style={{ color: 'var(--text-primary)' }} onClick={() => onSimulate(userId)}>Simular férias CLT</button></>}
            </p>
          )}
        </Field>

        <div className="grid grid-cols-2 gap-3">
          {kind === 'adjustment' ? <>
            <Field label="Data" required>
              <DateField value={start} onChange={setStart} aria-label="Data" />
            </Field>
            <Field label="Dias" required>
              <Input type="number" min={0} step={0.25} value={days} onChange={(e) => setDays(e.target.value)} aria-label="Dias" />
            </Field>
          </> : (
            <Field label="Datas" required className="col-span-2" hint="Para um dia só, basta marcar o início.">
              <DateRangeField className="sm:!w-80" start={start} end={end} onChange={(s, e) => { setStart(s); setEnd(e); if (s !== start) suggestPeriods(s) }} startLabel="Início" endLabel="Fim" />
            </Field>
          )}
        </div>

        {kind === 'adjustment' && (
          <div className="flex items-center gap-2 flex-wrap">
            <Pills value={[sign]} options={[{ id: 'add', label: 'Somar' }, { id: 'sub', label: 'Descontar' }]} onToggle={setSign} />
            {rules && rules.birthdayDays > 0 && (
              <Button variant="ghost" size="sm" onClick={() => { setSign('add'); setDays(String(rules.birthdayDays)); setDescription('Folga de aniversário') }}>Usar aniversário ({fmtSigned(rules.birthdayDays)})</Button>
            )}
          </div>
        )}
        {kind === 'extra' && (
          <Field label="Períodos trabalhados" required>
            <Pills value={periods} options={(['morning', 'afternoon', 'night'] as TimeOffPeriod[]).map((p) => ({ id: p, label: PERIOD_LABEL[p][0].toUpperCase() + PERIOD_LABEL[p].slice(1) }))}
              onToggle={(p) => setPeriods((s) => (s.includes(p) ? s.filter((x) => x !== p) : [...s, p]))} />
          </Field>
        )}
        {kind === 'day_off' && (
          <Field label="Período">
            <Pills value={[dayOffShape as string]} options={[{ id: 'full', label: 'Dia inteiro' }, { id: 'morning', label: 'Só a manhã' }, { id: 'afternoon', label: 'Só a tarde' }]}
              onToggle={(p) => setPeriods(p === 'full' ? ['morning', 'afternoon'] : [p as TimeOffPeriod])} />
          </Field>
        )}
        {kind === 'extra' && !ready && <p className="rounded-[var(--radius-lg)] p-3 text-[13px]" style={{ background: 'var(--surface-subtle)', color: 'var(--text-tertiary)' }}>Escolha as datas e os períodos para ver a soma dos créditos.</p>}
        {kind !== 'adjustment' && ready && (
          <div className="rounded-[var(--radius-lg)] p-3 text-[13px]" style={{ background: 'var(--surface-subtle)' }} aria-live="polite">
            {!current ? <span style={{ color: 'var(--text-tertiary)' }}>Calculando...</span>
              : current.error ? <span style={{ color: 'var(--color-danger-text)' }}>{current.error}</span>
              : current.data && (
                <>
                  {kind === 'extra' ? (
                    <p className="flex items-baseline justify-between gap-3" style={{ color: 'var(--text-secondary)' }}>
                      <span>Total de {start === realEnd ? day(start) : `${day(start)} a ${day(realEnd)}`}</span>
                      <strong className="text-lg" style={{ color: 'var(--color-success-text)' }}>{fmtSigned(current.data.amount)}</strong>
                    </p>
                  ) : (
                    <p className="font-medium" style={{ color: 'var(--text-primary)' }}>
                      {kind === 'clt_vacation' ? 'Não mexe nos créditos.' : <>Vale {fmtSigned(current.data.amount)} de crédito.</>}
                    </p>
                  )}
                  {finalKind !== kind && <p className="mt-1" style={{ color: 'var(--text-secondary)' }}>Mais de 2 dias corridos: conta como férias com créditos. Só os dias úteis descontam.</p>}
                  {kind === 'extra' && current.data.breakdown.length > 0 && (
                    <ul className="mt-1 space-y-0.5" style={{ color: 'var(--text-secondary)' }}>
                      {current.data.breakdown.slice(0, 10).map((b) => <li key={b.date}>{day(b.date)} ({DAY_LABEL[b.day]}): {b.periods.length} × 0,5 × {b.mult.toLocaleString('pt-BR')} = {fmtDays(b.value)}</li>)}
                      {current.data.breakdown.length > 10 && <li>e mais {current.data.breakdown.length - 10} dias</li>}
                      {periods.some((p) => p !== 'night') && workdaysSkipped > 0 && <li style={{ color: 'var(--text-tertiary)' }}>{workdaysSkipped === 1 ? 'O dia útil do intervalo só soma' : `Os ${workdaysSkipped} dias úteis do intervalo só somam`} se houver noite.</li>}
                    </ul>
                  )}
                  {kind !== 'clt_vacation' && (
                    <p className="mt-1" style={{ color: 'var(--text-secondary)' }}>
                      {base && <>Hoje este pedido vale {fmtSigned(base.amount)}. </>}Saldo na data{base ? ', sem ele' : ''}: {fmtDays(current.data.balance - back)}. Depois: <strong style={{ color: current.data.after - back < 0 ? 'var(--color-danger-text)' : undefined }}>{fmtDays(current.data.after - back)}</strong>.
                    </p>
                  )}
                  {inRange.length > 0 && <p className="mt-1" style={{ color: 'var(--text-secondary)' }}>{inRange.length === 1 ? 'Feriado' : 'Feriados'} no período: {inRange.map((h) => `${holidayNames[h] ?? 'Feriado'} (${day(h)})`).join(', ')}.</p>}
                  {overLimit && <p className="mt-1" style={{ color: 'var(--color-danger-text)' }}>Passa do limite negativo de {fmtDays(current.data.negativeLimit)}.</p>}
                </>
              )}
          </div>
        )}
        {kind === 'extra' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Cliente">
              <SearchableSelect value={clientId} onChange={(id) => { setClientId(id); if (id && projectId && !projects.find((p) => p.id === projectId)?.clientIds.includes(id)) setProjectId('') }}
                emptyOptionLabel="Nenhum" placeholder="Nenhum" options={clients.map((c) => ({ id: c.id, label: c.name }))} />
            </Field>
            <Field label="Projeto">
              <SearchableSelect value={projectId} onChange={setProjectId} emptyOptionLabel="Nenhum" placeholder="Nenhum" options={clientProjects.map((p) => ({ id: p.id, label: p.name }))} />
            </Field>
          </div>
        )}
        <Field label={kind === 'extra' ? 'O que foi ou será feito' : kind === 'adjustment' ? 'Justificativa' : 'Observação'} required={needsReason}>
          <Textarea rows={2} value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} placeholder={kind === 'extra' ? 'Ex: virada do ambiente de produção' : ''} />
        </Field>

        {ready && isAbsenceKind(kind) && <TeamOverlap userId={userId} startDate={start} endDate={realEnd} periods={kind === 'day_off' ? periods : ['morning', 'afternoon']} />}
        <ConflictList conflicts={conflicts} day={day} title={userId === me
          ? `Você tem ${conflicts.length} ${conflicts.length === 1 ? 'tarefa' : 'tarefas'} nessas datas. Depois da aprovação, você escolhe o que adiar, passar ou manter.`
          : `${nameOf(userId)} tem ${conflicts.length} ${conflicts.length === 1 ? 'tarefa' : 'tarefas'} nessas datas.`} />
      </div>
    </Modal>
  )
}
