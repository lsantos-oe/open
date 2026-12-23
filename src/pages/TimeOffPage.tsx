import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { addDays, format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { useAppStore } from '@/store/useAppStore'
import { useTimeOffStore } from '@/stores/useTimeOffStore'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { Card, PersonPanel } from '@/components/timeoff/PersonPanel'
import { TeamPanel } from '@/components/timeoff/TeamPanel'
import { NewRequestModal } from '@/components/timeoff/NewRequestModal'
import { BulkCreditsModal } from '@/components/timeoff/BulkCreditsModal'
import { CltSimulator } from '@/components/timeoff/CltSimulator'
import { RequestDetailModal } from '@/components/timeoff/RequestDetailModal'
import { PloomesSyncButton } from '@/components/timeoff/PloomesSyncButton'
import { useTimeOffContext } from '@/components/timeoff/useTimeOffContext'
import { useTeamView } from '@/components/timeoff/useTeamView'
import { ViewToggle } from '@/components/ui/ViewToggle'
import type { TimeOffKind } from '@/types/timeOff'
import { periodsText } from '@/utils/timeOff'
import { localTodayISO } from '@/utils/closeOut'

const RANGES = ['7', '15', '30', '60', '90'] as const
type Range = (typeof RANGES)[number]
const RANGE_KEY = 'open-timeoff-away-days'
const savedRange = (): Range => { try { return RANGES.find((d) => d === localStorage.getItem(RANGE_KEY)) ?? '30' } catch { return '30' } }

/** Férias e folgas. URL: ?tab=team (Minha equipe), &person=<id> (painel de um liderado), &request=<id> (abre o pedido). */
export default function TimeOffPage() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const { directory, me, isAdmin, day, nameOf, canApprove } = useTimeOffContext()
  const { canSwitch, view, setView, asLeader, inView, actsOn } = useTeamView()
  const { load, loaded, error, loading, balances, requests, absences } = useTimeOffStore()
  const [creating, setCreating] = useState<{ userId?: string; kind?: TimeOffKind } | null>(null)

  const { holidays, holidayNames } = useAppStore((s) => s.settings)
  const [simulating, setSimulating] = useState<string | null>(null)
  const [bulk, setBulk] = useState(false)
  const [range, setRange] = useState(savedRange)
  const changeRange = (d: Range) => { setRange(d); try { localStorage.setItem(RANGE_KEY, d) } catch { /* só não lembra na próxima vez */ } }

  const requestId = params.get('request')
  // Recarrega ao entrar e ao chegar por uma notificação: outra pessoa pode ter mudado algo
  useEffect(() => { void load() }, [load, requestId])

  const everyone = useMemo(
    () => directory.filter((p) => (p.id !== me || isAdmin) && balances[p.id] && p.active).map((p) => ({ id: p.id, name: p.name ?? p.email ?? '—' })),
    [directory, balances, me, isAdmin],
  )
  const people = useMemo(() => everyone.filter((p) => inView(p.id)), [everyone, inView])
  // a própria pessoa primeiro; quem abriu pelo painel de alguém continua na lista mesmo fora da visão atual
  const simulable = useMemo(() => [
    { id: me, name: nameOf(me) },
    ...everyone.filter((p) => p.id !== me && (inView(p.id) || p.id === simulating)),
  ], [me, nameOf, everyone, inView, simulating])
  const hasTeam = isAdmin || people.length > 0
  const tab = params.get('tab') === 'team' && hasTeam ? 'team' : 'me'
  const person = tab === 'team' ? everyone.find((p) => p.id === params.get('person')) : undefined
  const request = requests.find((r) => r.id === requestId)
  const waiting = requests.filter((r) => r.status === 'pending' && r.source === 'open' && actsOn(r.userId)).length

  function go(patch: Record<string, string | null>, replace = false) {
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k) }
      return next
    }, { replace })
  }
  const open = (id: string) => go({ request: id })

  const today = localTodayISO()
  const horizon = format(addDays(new Date(), Number(range)), 'yyyy-MM-dd')
  const nextHolidays = holidays.filter((h) => h >= today).slice(0, 4)
  const away = absences.filter((a) => a.endDate >= today && a.startDate <= horizon)

  if (!loaded) {
    return (
      <div className="p-8 max-w-screen-xl mx-auto">
        {error && !loading
          ? <EmptyState title="Não foi possível carregar Férias e folgas." description={error} action={{ label: 'Tentar de novo', onClick: () => void load() }} />
          : <p className="text-sm" style={{ color: 'var(--text-tertiary)' }}>Carregando...</p>}
      </div>
    )
  }

  return (
    <div className="px-4 pt-6 pb-24 sm:px-8 sm:pt-8 max-w-screen-xl mx-auto">
      <div className="flex items-center gap-2 mb-6 flex-wrap">
        <h1 className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>{t('nav.timeOff')}</h1>
        <div className="flex-1" />
        <Button size="sm" variant="secondary" onClick={() => setSimulating(person?.id ?? (tab === 'me' ? me : ''))}>Simular férias CLT</Button>
        {tab === 'me' ? <>
          <Button size="sm" variant="secondary" onClick={() => setCreating({ userId: me, kind: 'extra' })}>Registrar trabalho extra</Button>
          <Button size="sm" onClick={() => setCreating({ userId: me, kind: 'day_off' })}>Pedir folga ou férias</Button>
        </> : (!person || canApprove(person.id)) && (isAdmin || people.some((p) => actsOn(p.id))) && <>
          {!person && isAdmin && !asLeader && <PloomesSyncButton />}
          {!person && <Button size="sm" variant="secondary" onClick={() => setBulk(true)}>Lançar em tabela</Button>}
          <Button size="sm" onClick={() => setCreating({ userId: person?.id })}>{person ? 'Lançar para esta pessoa' : 'Lançar para alguém'}</Button>
        </>}
      </div>

      {hasTeam && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-6"><div className="flex gap-1" role="tablist">
          {([['me', 'Meu painel'], ['team', `Minha equipe${waiting ? ` (${waiting})` : ''}`]] as const).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => go({ tab: id === 'team' ? 'team' : null, person: null })}
              className="px-3 py-1.5 text-[13px] font-medium rounded-full transition-colors hover:text-[var(--text-primary)]"
              style={{ background: tab === id ? 'var(--surface-subtle)' : 'transparent', color: tab === id ? 'var(--text-primary)' : 'var(--text-tertiary)' }}>{label}</button>
          ))}
        </div>
          {canSwitch && tab === 'team' && !person && (
            <div className="ml-auto" role="group" aria-label="Ver Minha equipe como">
              <ViewToggle value={view} onChange={setView} options={[{ value: 'leader', label: 'Visão de líder' }, { value: 'admin', label: 'Visão de admin' }]} />
            </div>
          )}
        </div>
      )}

      {tab === 'me' && <>
        <PersonPanel userId={me} onOpen={open} />
        <Card title={`Quem estará ausente nos próximos ${range} dias`} extra={<div role="group" aria-label="Quantos dias mostrar" className="max-w-full overflow-x-auto [&_button]:shrink-0"><ViewToggle value={range} onChange={changeRange} options={RANGES.map((d) => ({ value: d, label: d }))} /></div>}>
          {away.length === 0 ? <p className="text-[13px]" style={{ color: 'var(--text-tertiary)' }}>Ninguém tem ausência marcada nesse período.</p> : (
            <ul className="space-y-1.5">{away.map((a, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-x-3 text-[13px]"><span className="min-w-0" style={{ color: 'var(--text-primary)' }}>{nameOf(a.userId)}{a.userId === me && <span style={{ color: 'var(--text-tertiary)' }}> (você)</span>}</span>
                <span className="text-right" style={{ color: 'var(--text-secondary)' }}>{a.startDate === a.endDate ? day(a.startDate) : `${day(a.startDate)} a ${day(a.endDate)}`}{a.periods.length === 1 ? `, ${periodsText(a.periods)}` : ''}</span></li>
            ))}</ul>
          )}
        </Card>
        {nextHolidays.length > 0 && (
          <Card title="Próximos feriados">
            <ul className="space-y-1.5">{nextHolidays.map((h) => (
              <li key={h} className="flex flex-wrap justify-between gap-x-3 text-[13px]"><span className="min-w-0" style={{ color: 'var(--text-primary)' }}>{holidayNames[h] ?? 'Feriado'}</span>
                <span className="text-right" style={{ color: 'var(--text-secondary)' }}>{format(parseISO(h), 'EEEE', { locale: ptBR })}, {day(h)}</span></li>
            ))}</ul>
          </Card>
        )}
      </>}
      {tab === 'team' && !person && <TeamPanel people={people} onOpen={open} onPerson={(id) => go({ person: id })} />}
      {tab === 'team' && person && <>
        <div className="flex items-center gap-2 mb-4"><Button size="sm" variant="ghost" onClick={() => go({ person: null })}>← Equipe</Button><h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>{person.name}</h2></div>
        <PersonPanel userId={person.id} onOpen={open} />
      </>}

      {creating && <NewRequestModal userId={creating.userId} initialKind={creating.kind} onClose={() => setCreating(null)} onSimulate={(id) => { setCreating(null); setSimulating(id) }} onCreated={(id) => {
        setCreating(null)
        // Lançado já aprovado: abre o pedido para resolver as tarefas na hora
        const r = useTimeOffStore.getState().requests.find((x) => x.id === id)
        if (r?.status === 'approved' && r.kind !== 'adjustment' && r.kind !== 'extra') open(id)
      }} />}
      {simulating !== null && <CltSimulator userId={simulating} people={simulable} onPerson={setSimulating} onClose={() => setSimulating(null)} onOpen={(id) => { setSimulating(null); open(id) }} />}
      {bulk && <BulkCreditsModal onClose={() => setBulk(false)} />}
      {request && <RequestDetailModal key={request.id} request={request} onOpen={open} onClose={() => go({ request: null }, true)} />}
    </div>
  )
}
