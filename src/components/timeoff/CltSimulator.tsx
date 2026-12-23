import { ReactNode, useMemo, useState } from 'react'
import { eachDayOfInterval, format, getDay, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { useAppStore } from '@/store/useAppStore'
import { useTimeOffStore } from '@/stores/useTimeOffStore'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Input'
import { SearchableSelect } from '@/components/ui/SearchableSelect'
import { DateRangeField } from '@/components/ui/DatePicker'
import type { TimeOffRequest } from '@/types/timeOff'
import { Switch } from '@/components/ui/FilterMenu'
import { fmtDays, isAbsenceKind, kindLabel, usesCredits } from '@/utils/timeOff'
import { localTodayISO } from '@/utils/closeOut'
import { betterStart, cltWarnings, shorterWithBridges, simulateClt } from '@/utils/cltSimulation'
import { ConflictList, scopeName } from './ConflictList'
import { TeamOverlap } from './TeamOverlap'
import { useTimeOffContext } from './useTimeOffContext'

const CHARGED = 'var(--oe-primary)'
const FREE = 'var(--color-success-text)'
const APPROVED = '#5B6FB5'
const weekday = (iso: string) => format(parseISO(iso), 'EEE, d MMM', { locale: ptBR })

/** Só simula: férias CLT são pedidas e aprovadas no Ploomes. Nada é gravado aqui. */
interface Props {
  /** Vazio = ainda falta escolher a pessoa. */
  userId: string
  /** Quem dá para simular (a própria pessoa e os liderados). Com uma só, o campo não aparece. */
  people: { id: string; name: string }[]
  onPerson: (userId: string) => void
  onClose: () => void
  onOpen: (requestId: string) => void
}

export function CltSimulator({ userId, people, onPerson, onClose, onOpen }: Props) {
  const { me, day, nameOf, conflictsOf } = useTimeOffContext()
  const { holidays, holidayNames, workdays } = useAppStore((s) => s.settings)
  const { clt, requests } = useTimeOffStore()
  const [bridges, setBridges] = useState(false)
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const balance = clt[userId]
  const today = localTodayISO()

  const own = useMemo(() => requests.filter((r) => r.userId === userId && r.status === 'approved' && isAbsenceKind(r.kind)), [requests, userId])
  const cal = useMemo(() => ({ holidays, workdays, absences: own, bridges }), [holidays, workdays, own, bridges])
  const ready = !!userId && !!start && !!end && end >= start
  const sim = useMemo(() => (ready ? simulateClt(start, end, cal) : null), [ready, start, end, cal])
  const better = useMemo(() => (sim ? betterStart(sim, today, cal, balance?.expiresOn) : null), [sim, today, cal, balance])
  const rules = useMemo(() => (sim ? cltWarnings(sim, { today, balance, day, others: requests.filter((r) => r.userId === userId && r.kind === 'clt_vacation' && (r.status === 'approved' || r.status === 'pending')) }) : []), [sim, today, balance, day, requests, userId])
  const shorter = useMemo(() => (sim ? shorterWithBridges(sim, cal) : null), [sim, cal])
  const conflicts = useMemo(() => (ready ? conflictsOf({ userId, kind: 'clt_vacation', startDate: start, endDate: end }) : []), [ready, userId, start, end, conflictsOf])
  const projects = [...new Set(conflicts.filter((c) => c.scope.kind !== 'standalone').map(scopeName))]
  const overlaps = ready ? own.filter((r) => r.startDate <= end && r.endDate >= start) : []
  const absenceOn = (iso: string) => own.find((r) => r.startDate <= iso && r.endDate >= iso)
  /** Quanto dos créditos cai entre duas datas. */
  const creditsIn = (list: TimeOffRequest[], from: string, to: string) => list.filter(usesCredits)
    .reduce((n, r) => n + r.breakdown.filter((b) => b.date >= from && b.date <= to).reduce((m, b) => m + Math.abs(b.value), 0), 0)
  // dias que emendam por serem folga já aprovada: não saem do saldo CLT, mas já saíram dos créditos
  const creditsAround = sim ? creditsIn(own, sim.offFrom, sim.offTo) - creditsIn(own, sim.start, sim.end) : 0
  const left = sim && balance ? balance.balance - sim.charged : null
  const names = (list: string[]) => list.map((h) => `${holidayNames[h] ?? 'Feriado'} (${day(h)})`).join(', ')

  const workday = (iso: string) => {
    const w = getDay(parseISO(iso))
    return w !== 0 && (w !== 6 || workdays === 'mon-sat') && !holidays.includes(iso)
  }
  const stat = (label: string, value: string, hint: string, color?: string) => (
    <div className="rounded-[var(--radius-lg)] p-3" style={{ background: 'var(--surface-subtle)' }}>
      <p className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>{label}</p>
      <p className="text-xl font-bold" style={{ color: color ?? 'var(--text-primary)' }}>{value}</p>
      <p className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>{hint}</p>
    </div>
  )
  const warn = (text: ReactNode) => <p className="rounded-[var(--radius-lg)] px-3 py-2 text-[12.5px]" style={{ background: 'var(--badge-amber-bg)', color: 'var(--text-primary)' }}>{text}</p>

  return (
    <Modal open size="lg" title={!userId || userId === me ? 'Simular férias CLT' : `Simular férias CLT: ${nameOf(userId)}`} onClose={onClose}
      footer={<Button variant="secondary" onClick={onClose}>Fechar</Button>}>
      <div className="space-y-4">
        {people.length > 1 && (
          <Field label="Pessoa" required>
            <SearchableSelect value={userId} onChange={onPerson} placeholder="Escolha a pessoa"
              options={people.map((p) => ({ id: p.id, label: `${p.name}${p.id === me ? ' (você)' : ''}` }))} />
          </Field>
        )}
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <Field label="Período das férias" required>
          <DateRangeField className="sm:!w-80" start={start} end={end} onChange={(s, e) => { setStart(s); setEnd(e) }} startLabel="Início" endLabel="Fim" />
        </Field>
        <label className="flex items-center gap-2 pb-2.5 text-[13px] cursor-pointer" style={{ color: 'var(--text-primary)' }} title="Conta como folga o dia útil sozinho entre um feriado e o fim de semana ou outro feriado. Confirme com a empresa.">
          <Switch checked={bridges} onChange={setBridges} label="Emendar feriados" /><span onClick={() => setBridges(!bridges)}>Emendar feriados</span>
        </label>
        </div>
        {!sim ? <p className="rounded-[var(--radius-lg)] p-3 text-[13px]" style={{ background: 'var(--surface-subtle)', color: 'var(--text-tertiary)' }}>
          {userId ? 'Escolha as datas' : 'Escolha a pessoa e as datas'} para ver o desconto, o saldo que sobra, os dias reais de descanso e as tarefas afetadas.{balance ? ` Saldo hoje: ${fmtDays(balance.balance)}.` : ''}
        </p> : <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {stat('Desconto', fmtDays(sim.charged), 'dias corridos, com fins de semana e feriados')}
            {left === null ? stat('Sobra', '—', 'sem saldo CLT lido do Ploomes')
              : stat('Sobra', fmtDays(left), `de ${fmtDays(balance!.balance)}${balance!.expiresOn ? `, vencem em ${day(balance!.expiresOn)}` : ''}`, left < 0 ? 'var(--color-danger-text)' : undefined)}
            {stat('Descanso real', `${fmtDays(sim.offDays)}`, sim.offDays > sim.charged ? `seguidos, ${fmtDays(sim.offDays - sim.charged)} além do desconto${creditsAround > 0 ? `. Inclui ${fmtDays(creditsAround)} já ${creditsAround < 2 ? 'descontado' : 'descontados'} dos créditos` : ''}` : 'seguidos, igual ao desconto', FREE)}
          </div>
          <div>
            <p className="text-[13px] mb-2" style={{ color: 'var(--text-primary)' }}>
              Último dia de trabalho: <strong>{weekday(sim.lastWorkday)}</strong>. Volta: <strong>{weekday(sim.returnDay)}</strong>.
            </p>
            <div className="flex flex-wrap gap-1" data-testid="clt-days">
              {eachDayOfInterval({ start: parseISO(sim.offFrom), end: parseISO(sim.offTo) }).map((d) => {
                const iso = format(d, 'yyyy-MM-dd')
                const charged = iso >= sim.start && iso <= sim.end
                const holiday = holidays.includes(iso)
                const bridge = sim.bridgeDays.includes(iso)
                // folga já aprovada, nos dias que seriam de trabalho
                const approved = workday(iso) && !bridge ? absenceOn(iso) : undefined
                const why = holiday ? ` (${holidayNames[iso] ?? 'feriado'})` : bridge ? ' (emenda)' : approved ? ` (${kindLabel(approved)}, já aprovado)` : ''
                return <span key={iso} title={`${weekday(iso)}: ${charged ? 'sai do saldo' : 'não sai do saldo'}${why}`}
                  className="flex flex-col items-center justify-center text-[10.5px] leading-tight text-white"
                  style={{ width: 28, height: 32, borderRadius: 6, background: charged ? CHARGED : approved ? APPROVED : FREE, boxShadow: charged && approved ? `inset 0 -5px 0 ${APPROVED}` : undefined, opacity: charged && [0, 6].includes(getDay(d)) ? 0.75 : 1, outline: holiday ? '2px solid var(--color-warning-text)' : bridge ? '2px dashed #fff' : undefined, outlineOffset: bridge ? -4 : -2 }}>
                  <span>{'DSTQQSS'[getDay(d)]}</span><span className="font-semibold">{d.getDate()}</span></span>
              })}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[12px]" style={{ color: 'var(--text-tertiary)' }}>
              {([['Sai do saldo', { background: CHARGED }], ['Colado nas férias, não sai do saldo', { background: FREE }], ['Feriado', { border: '2px solid var(--color-warning-text)' }],
                ...(sim.bridgeDays.length ? [['Emenda', { border: '2px dashed var(--text-tertiary)' }] as const] : []),
                ...(own.some((r) => r.startDate <= sim.offTo && r.endDate >= sim.offFrom) ? [['Folga já aprovada', { background: APPROVED }] as const] : [])] as const).map(([l, st]) => <span key={l} className="flex items-center gap-1.5"><span style={{ width: 10, height: 10, borderRadius: 3, ...st }} />{l}</span>)}
            </div>
          </div>
          {rules.length > 0 && (
            <div className="rounded-[var(--radius-lg)] px-3 py-2 text-[12.5px]" style={{ background: 'var(--badge-amber-bg)', color: 'var(--text-primary)' }} data-testid="clt-rules">
              <p className="font-medium" style={{ color: 'var(--color-warning-text)' }}>Confira antes de pedir</p>
              <ul className="mt-1 space-y-1 list-disc pl-4">{rules.map((r) => <li key={r}>{r}</li>)}</ul>
            </div>
          )}
          {overlaps.map((r) => {
            const [from, to] = [r.startDate > start ? r.startDate : start, r.endDate < end ? r.endDate : end]
            const twice = creditsIn([r], from, to)
            return <div key={r.id}>{warn(<>{from === to ? `Em ${day(from)}` : `De ${day(from)} a ${day(to)}`} já está aprovado: {kindLabel(r)}.{twice > 0 && ` Esses dias já descontam ${fmtDays(twice)} dos créditos e descontariam também do saldo CLT. Antes de pedir, mude ou cancele o que está aprovado.`}{' '}
              <button type="button" className="underline font-medium" onClick={() => onOpen(r.id)}>Abrir pedido</button></>)}</div>
          })}
          {bridges && (sim.bridgeDays.length === 0 ? <p className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>Não há feriado para emendar nessas datas.</p>
            : <p className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>{sim.bridgeDays.length === 1 ? 'Emenda' : 'Emendas'} em {sim.bridgeDays.map((d) => day(d)).join(', ')}. Depende da empresa: confirme antes de pedir.</p>)}
          {(sim.holidaysInside.length > 0 || sim.holidaysAround.length > 0) && (
            <div className="text-[13px] space-y-1" style={{ color: 'var(--text-secondary)' }}>
              {sim.holidaysInside.length > 0 && <p>Dentro das férias, saem do saldo: {names(sim.holidaysInside)}.</p>}
              {sim.holidaysAround.length > 0 && <p>Colados nas férias, não saem do saldo: {names(sim.holidaysAround)}.</p>}
            </div>
          )}
          {shorter && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-lg)] px-3 py-2 text-[13px]" style={{ background: 'var(--badge-green-bg)', color: 'var(--text-primary)' }}>
              <span className="min-w-0">Com a emenda, de {day(shorter.start)} a {day(shorter.end)} dá o mesmo descanso com só <strong>{fmtDays(shorter.charged)}</strong> de desconto.</span>
              <Button size="sm" variant="secondary" onClick={() => { setStart(shorter.start); setEnd(shorter.end) }}>Usar essas datas</Button>
            </div>
          )}
          {better && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-lg)] px-3 py-2 text-[13px]" style={{ background: 'var(--badge-green-bg)', color: 'var(--text-primary)' }}>
              <span className="min-w-0">Rende mais: de {day(better.start)} a {day(better.end)} são <strong>{fmtDays(better.offDays)}</strong> seguidos com o mesmo desconto.</span>
              <Button size="sm" variant="secondary" onClick={() => { setStart(better.start); setEnd(better.end) }}>Usar essas datas</Button>
            </div>
          )}
          <TeamOverlap userId={userId} startDate={start} endDate={end} periods={['morning', 'afternoon']} />
          {conflicts.length === 0 ? <p className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>Nenhuma tarefa, marco ou reunião nessas datas.</p> : <>
            {projects.length > 0 && <p className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>{projects.length === 1 ? 'Projeto ou incidente afetado' : 'Projetos e incidentes afetados'}: <strong style={{ color: 'var(--text-primary)' }}>{projects.join(', ')}</strong>.</p>}
            <ConflictList conflicts={conflicts} day={day} title={`${conflicts.length} ${conflicts.length === 1 ? 'item cai' : 'itens caem'} nessas datas`} />
          </>}
        </>}
        <div className="border-t pt-3 text-[12.5px]" style={{ borderColor: 'var(--border-default)', color: 'var(--text-secondary)' }}>
          <p className="font-medium mb-1" style={{ color: 'var(--text-primary)' }}>Isto é só uma simulação. Para tirar as férias:</p>
          <ol className="list-decimal pl-5 space-y-0.5"><li>Peça no Ploomes.</li><li>O líder aprova no Ploomes.</li><li>O DP aprova no Ploomes.</li><li>As férias aparecem no Open na próxima atualização do Ploomes.</li></ol>
        </div>
      </div>
    </Modal>
  )
}
