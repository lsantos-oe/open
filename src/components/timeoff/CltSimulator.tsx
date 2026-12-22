import { ReactNode, useMemo, useState } from 'react'
import { eachDayOfInterval, format, getDay, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { useAppStore } from '@/store/useAppStore'
import { useTimeOffStore } from '@/stores/useTimeOffStore'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Input'
import { DateRangeField } from '@/components/ui/DatePicker'
import { fmtDays } from '@/utils/timeOff'
import { localTodayISO } from '@/utils/closeOut'
import { betterStart, bridgeScenarios, simulateClt } from '@/utils/cltSimulation'
import { ConflictList, scopeName } from './ConflictList'
import { useTimeOffContext } from './useTimeOffContext'

const CHARGED = 'var(--oe-primary)'
const FREE = 'var(--color-success-text)'
const weekday = (iso: string) => format(parseISO(iso), 'EEE, d MMM', { locale: ptBR })

/** Só simula: férias CLT são pedidas e aprovadas no Ploomes. Nada é gravado aqui. */
export function CltSimulator({ userId, onClose }: { userId: string; onClose: () => void }) {
  const { me, day, nameOf, conflictsOf } = useTimeOffContext()
  const { holidays, holidayNames, workdays } = useAppStore((s) => s.settings)
  const { clt, absences } = useTimeOffStore()
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const balance = clt[userId]
  const today = localTodayISO()

  const cal = useMemo(() => ({ holidays, workdays, absences: absences.filter((a) => a.userId === userId) }), [holidays, workdays, absences, userId])
  const ready = !!start && !!end && end >= start
  const sim = useMemo(() => (ready ? simulateClt(start, end, cal) : null), [ready, start, end, cal])
  const better = useMemo(() => (sim ? betterStart(sim, today, cal) : null), [sim, today, cal])
  const bridges = useMemo(() => (sim ? bridgeScenarios(sim, cal) : []), [sim, cal])
  const conflicts = useMemo(() => (ready ? conflictsOf({ userId, kind: 'clt_vacation', startDate: start, endDate: end }) : []), [ready, userId, start, end, conflictsOf])
  const projects = [...new Set(conflicts.filter((c) => c.scope.kind !== 'standalone').map(scopeName))]
  const overlap = ready && cal.absences.some((a) => a.startDate <= end && a.endDate >= start)
  const left = sim && balance ? balance.balance - sim.charged : null
  const names = (list: string[]) => list.map((h) => `${holidayNames[h] ?? 'Feriado'} (${day(h)})`).join(', ')

  const stat = (label: string, value: string, hint: string, color?: string) => (
    <div className="rounded-[var(--radius-lg)] p-3" style={{ background: 'var(--surface-subtle)' }}>
      <p className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>{label}</p>
      <p className="text-xl font-bold" style={{ color: color ?? 'var(--text-primary)' }}>{value}</p>
      <p className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>{hint}</p>
    </div>
  )
  const warn = (text: ReactNode) => <p className="rounded-[var(--radius-lg)] px-3 py-2 text-[12.5px]" style={{ background: 'var(--badge-amber-bg)', color: 'var(--text-primary)' }}>{text}</p>

  return (
    <Modal open size="lg" title={userId === me ? 'Simular férias CLT' : `Simular férias CLT: ${nameOf(userId)}`} onClose={onClose}
      footer={<Button variant="secondary" onClick={onClose}>Fechar</Button>}>
      <div className="space-y-4">
        <Field label="Período das férias" required>
          <DateRangeField className="sm:!w-80" start={start} end={end} onChange={(s, e) => { setStart(s); setEnd(e) }} startLabel="Início" endLabel="Fim" />
        </Field>
        {!sim ? <p className="rounded-[var(--radius-lg)] p-3 text-[13px]" style={{ background: 'var(--surface-subtle)', color: 'var(--text-tertiary)' }}>
          Escolha as datas para ver o desconto, o saldo que sobra, os dias reais de descanso e as tarefas afetadas.{balance ? ` Saldo hoje: ${fmtDays(balance.balance)}.` : ''}
        </p> : <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {stat('Desconto', fmtDays(sim.charged), 'dias corridos, com fins de semana e feriados')}
            {left === null ? stat('Sobra', '—', 'sem saldo CLT lido do Ploomes')
              : stat('Sobra', fmtDays(left), `de ${fmtDays(balance!.balance)}${balance!.expiresOn ? `, vencem em ${day(balance!.expiresOn)}` : ''}`, left < 0 ? 'var(--color-danger-text)' : undefined)}
            {stat('Descanso real', `${fmtDays(sim.offDays)}`, sim.offDays > sim.charged ? `seguidos, ${fmtDays(sim.offDays - sim.charged)} além do desconto` : 'seguidos, igual ao desconto', FREE)}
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
                return <span key={iso} title={`${weekday(iso)}: ${charged ? 'sai do saldo' : 'não sai do saldo'}${holiday ? ` (${holidayNames[iso] ?? 'feriado'})` : ''}`}
                  className="flex flex-col items-center justify-center text-[10.5px] leading-tight text-white"
                  style={{ width: 28, height: 32, borderRadius: 6, background: charged ? CHARGED : FREE, opacity: charged && [0, 6].includes(getDay(d)) ? 0.75 : 1, outline: holiday ? '2px solid var(--color-warning-text)' : undefined, outlineOffset: -2 }}>
                  <span>{'DSTQQSS'[getDay(d)]}</span><span className="font-semibold">{d.getDate()}</span></span>
              })}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[12px]" style={{ color: 'var(--text-tertiary)' }}>
              {([['Sai do saldo', { background: CHARGED }], ['Colado nas férias, não sai do saldo', { background: FREE }], ['Feriado', { border: '2px solid var(--color-warning-text)' }]] as const).map(([l, st]) => <span key={l} className="flex items-center gap-1.5"><span style={{ width: 10, height: 10, borderRadius: 3, ...st }} />{l}</span>)}
            </div>
          </div>
          {sim.startNotAllowed && warn('A CLT não permite começar férias nos 2 dias antes de feriado ou do descanso semanal, nem no próprio dia. Confirme a data com o DP.')}
          {sim.charged < 5 && warn('Pela CLT, cada período de férias tem pelo menos 5 dias corridos, e um deles pelo menos 14.')}
          {left !== null && left < 0 && warn(`Faltam ${fmtDays(-left)} de saldo para esse período.`)}
          {balance?.expiresOn && end > balance.expiresOn && warn(`O saldo atual vence em ${day(balance.expiresOn)}, antes do fim desse período.`)}
          {overlap && warn('Já existe uma ausência aprovada nessas datas.')}
          {(sim.holidaysInside.length > 0 || sim.holidaysAround.length > 0) && (
            <div className="text-[13px] space-y-1" style={{ color: 'var(--text-secondary)' }}>
              {sim.holidaysInside.length > 0 && <p>Dentro das férias, saem do saldo: {names(sim.holidaysInside)}.</p>}
              {sim.holidaysAround.length > 0 && <p>Colados nas férias, não saem do saldo: {names(sim.holidaysAround)}.</p>}
            </div>
          )}
          {sim && bridges.length > 0 && (
            <div className="rounded-[var(--radius-lg)] p-3 text-[13px]" style={{ background: 'var(--surface-subtle)', color: 'var(--text-secondary)' }} data-testid="clt-bridges">
              <p className="font-medium mb-1" style={{ color: 'var(--text-primary)' }}>Com e sem emenda</p>
              <ul className="space-y-1.5">
                <li>Sem emenda: <strong style={{ color: 'var(--text-primary)' }}>{fmtDays(sim.offDays)}</strong> de descanso e {fmtDays(sim.charged)} de desconto.</li>
                {bridges.map((b) => (
                  <li key={b.days.join()}>
                    Caso tenha emenda {b.days.length > 1 ? 'em todos esses dias' : `em ${weekday(b.days[0])}`}: <strong style={{ color: 'var(--text-primary)' }}>{fmtDays(b.sim.offDays)}</strong> de descanso e {fmtDays(b.sim.charged)} de desconto{b.sim.offDays > sim.offDays ? `, com volta ${weekday(b.sim.returnDay)}` : ''}.
                    {b.shorter && <span className="block">Nesse caso, férias de {day(b.shorter.start)} a {day(b.shorter.end)} dão {b.shorter.offDays > b.sim.offDays ? fmtDays(b.shorter.offDays) + ' de descanso' : 'o mesmo descanso'} com só <strong style={{ color: 'var(--text-primary)' }}>{fmtDays(b.shorter.charged)}</strong> de desconto.</span>}
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[12px]" style={{ color: 'var(--text-tertiary)' }}>A emenda depende da empresa. Confirme antes de pedir.</p>
            </div>
          )}
          {better && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-lg)] px-3 py-2 text-[13px]" style={{ background: 'var(--badge-green-bg)', color: 'var(--text-primary)' }}>
              <span className="min-w-0">Rende mais: de {day(better.start)} a {day(better.end)} são <strong>{fmtDays(better.offDays)}</strong> seguidos com o mesmo desconto.</span>
              <Button size="sm" variant="secondary" onClick={() => { setStart(better.start); setEnd(better.end) }}>Usar essas datas</Button>
            </div>
          )}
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
