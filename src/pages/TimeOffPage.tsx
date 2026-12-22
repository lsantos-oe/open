import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { addDays, format } from 'date-fns'
import { useTimeOffStore } from '@/stores/useTimeOffStore'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { Card, PersonPanel } from '@/components/timeoff/PersonPanel'
import { TeamPanel } from '@/components/timeoff/TeamPanel'
import { NewRequestModal } from '@/components/timeoff/NewRequestModal'
import { BulkCreditsModal } from '@/components/timeoff/BulkCreditsModal'
import { RequestDetailModal } from '@/components/timeoff/RequestDetailModal'
import { PloomesSyncButton } from '@/components/timeoff/PloomesSyncButton'
import { useTimeOffContext } from '@/components/timeoff/useTimeOffContext'
import type { TimeOffKind } from '@/types/timeOff'
import { periodsText } from '@/utils/timeOff'
import { localTodayISO } from '@/utils/closeOut'

/** Férias e folgas. URL: ?tab=team (Minha equipe), &person=<id> (painel de um liderado), &request=<id> (abre o pedido). */
export default function TimeOffPage() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const { directory, me, isAdmin, day, nameOf, canApprove } = useTimeOffContext()
  const { load, loaded, error, loading, balances, requests, absences } = useTimeOffStore()
  const [creating, setCreating] = useState<{ userId?: string; kind?: TimeOffKind } | null>(null)

  const [bulk, setBulk] = useState(false)

  const requestId = params.get('request')
  // Recarrega ao entrar e ao chegar por uma notificação: outra pessoa pode ter mudado algo
  useEffect(() => { void load() }, [load, requestId])

  const people = useMemo(
    () => directory.filter((p) => (p.id !== me || isAdmin) && balances[p.id] && p.active).map((p) => ({ id: p.id, name: p.name ?? p.email ?? '—' })),
    [directory, balances, me, isAdmin],
  )
  const hasTeam = isAdmin || people.length > 0
  const tab = params.get('tab') === 'team' && hasTeam ? 'team' : 'me'
  const person = tab === 'team' ? people.find((p) => p.id === params.get('person')) : undefined
  const request = requests.find((r) => r.id === requestId)
  const waiting = requests.filter((r) => r.status === 'pending' && r.source === 'open' && canApprove(r.userId)).length

  function go(patch: Record<string, string | null>, replace = false) {
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k) }
      return next
    }, { replace })
  }
  const open = (id: string) => go({ request: id })

  const today = localTodayISO()
  const horizon = format(addDays(new Date(), 30), 'yyyy-MM-dd')
  const away = absences.filter((a) => a.userId !== me && a.endDate >= today && a.startDate <= horizon)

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
        {tab === 'me' ? <>
          <Button size="sm" variant="secondary" onClick={() => setCreating({ userId: me, kind: 'extra' })}>Registrar trabalho extra</Button>
          <Button size="sm" onClick={() => setCreating({ userId: me, kind: 'day_off' })}>Pedir folga ou férias</Button>
        </> : (!person || canApprove(person.id)) && (isAdmin || people.some((p) => canApprove(p.id))) && <>
          {!person && isAdmin && <PloomesSyncButton />}
          {!person && <Button size="sm" variant="secondary" onClick={() => setBulk(true)}>Lançar em tabela</Button>}
          <Button size="sm" onClick={() => setCreating({ userId: person?.id })}>{person ? 'Lançar para esta pessoa' : 'Lançar para alguém'}</Button>
        </>}
      </div>

      {hasTeam && (
        <div className="flex gap-1 mb-6" role="tablist">
          {([['me', 'Meu painel'], ['team', `Minha equipe${waiting ? ` (${waiting})` : ''}`]] as const).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => go({ tab: id === 'team' ? 'team' : null, person: null })}
              className="px-3 py-1.5 text-[13px] font-medium rounded-full transition-colors hover:text-[var(--text-primary)]"
              style={{ background: tab === id ? 'var(--surface-subtle)' : 'transparent', color: tab === id ? 'var(--text-primary)' : 'var(--text-tertiary)' }}>{label}</button>
          ))}
        </div>
      )}

      {tab === 'me' && <>
        <PersonPanel userId={me} onOpen={open} />
        <Card title="Quem estará ausente nos próximos 30 dias">
          {away.length === 0 ? <p className="text-[13px]" style={{ color: 'var(--text-tertiary)' }}>Ninguém do time tem ausência marcada.</p> : (
            <ul className="space-y-1.5">{away.map((a, i) => (
              <li key={i} className="flex justify-between gap-3 text-[13px]"><span className="min-w-0" style={{ color: 'var(--text-primary)' }}>{nameOf(a.userId)}</span>
                <span className="text-right" style={{ color: 'var(--text-secondary)' }}>{a.startDate === a.endDate ? day(a.startDate) : `${day(a.startDate)} a ${day(a.endDate)}`}{a.periods.length === 1 ? `, ${periodsText(a.periods)}` : ''}</span></li>
            ))}</ul>
          )}
        </Card>
      </>}
      {tab === 'team' && !person && <TeamPanel people={people} onOpen={open} onPerson={(id) => go({ person: id })} />}
      {tab === 'team' && person && <>
        <div className="flex items-center gap-2 mb-4"><Button size="sm" variant="ghost" onClick={() => go({ person: null })}>← Equipe</Button><h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>{person.name}</h2></div>
        <PersonPanel userId={person.id} onOpen={open} />
      </>}

      {creating && <NewRequestModal userId={creating.userId} initialKind={creating.kind} onClose={() => setCreating(null)} onCreated={(id) => {
        setCreating(null)
        // Lançado já aprovado: abre o pedido para resolver as tarefas na hora
        const r = useTimeOffStore.getState().requests.find((x) => x.id === id)
        if (r?.status === 'approved' && r.kind !== 'adjustment' && r.kind !== 'extra') open(id)
      }} />}
      {bulk && <BulkCreditsModal onClose={() => setBulk(false)} />}
      {request && <RequestDetailModal key={request.id} request={request} onClose={() => go({ request: null }, true)} />}
    </div>
  )
}
