import { useMemo, useState } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { useTimeOffStore } from '@/stores/useTimeOffStore'
import { supabase } from '@/lib/supabase'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Input } from '@/components/ui/Input'
import { DateField } from '@/components/ui/DatePicker'
import { SearchableSelect } from '@/components/ui/SearchableSelect'
import type { Entry, EntryOwner } from '@/types'
import type { TaskDecisionKind, TimeOffRequest } from '@/types/timeOff'
import { entryOwnersOf, ownerResolver } from '@/utils/involvement'
import { taskLink } from '@/utils/notificationLinks'
import { AbsenceConflict, phasesOf, planPostpone, returnDate, workloads } from '@/utils/timeOff'
import { conflictWhen, scopeName } from './ConflictList'
import { useTimeOffContext } from './useTimeOffContext'

/** Item por item: adiar, passar para outra pessoa ou manter. Cada escolha é executada na hora. */
export function TaskResolution({ request }: { request: TimeOffRequest }) {
  const { me, day, nameOf, conflictsOf, undecidedOf } = useTimeOffContext()
  const decisions = useTimeOffStore((s) => s.decisions)
  const mine = request.userId === me
  const conflicts = conflictsOf(request)
  const pending = undecidedOf(request)
  const kept = conflicts.filter((c) => !pending.some((p) => p.entry.id === c.entry.id))
  const done = decisions.filter((d) => d.requestId === request.id && !conflicts.some((c) => c.entry.id === d.entryId))
  if (conflicts.length === 0 && done.length === 0) {
    return <p className="text-[13px]" style={{ color: 'var(--text-tertiary)' }}>Nenhuma tarefa em aberto nessas datas.</p>
  }
  return (
    <div className="space-y-3">
      {pending.length > 0 && (
        <p className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>
          {mine ? 'Estas tarefas caem na sua ausência.' : `Estas tarefas caem na ausência de ${nameOf(request.userId)}.`} O que você escolher já é feito no Open.
        </p>
      )}
      {pending.map((c) => <Item key={c.entry.id} request={request} conflict={c} />)}
      {kept.map((c) => <Item key={c.entry.id} request={request} conflict={c} kept />)}
      {done.length > 0 && (
        <ul className="space-y-1 text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
          {done.map((d) => <li key={d.entryId}>✓ {d.entryName}: {d.decision === 'postpone' ? 'adiada' : d.decision === 'reassign' ? 'passada' : 'mantida'}{d.detail ? ` ${d.detail}` : ''} <span style={{ color: 'var(--text-tertiary)' }}>({nameOf(d.decidedBy)})</span></li>)}
        </ul>
      )}
    </div>
  )
}

function Item({ request, conflict: c, kept }: { request: TimeOffRequest; conflict: AbsenceConflict; kept?: boolean }) {
  const { directory, work, me, day, nameOf } = useTimeOffContext()
  const { settings, projectCycles } = useAppStore()
  const absences = useTimeOffStore((s) => s.absences)
  const recordDecision = useTimeOffStore((s) => s.recordDecision)
  const [mode, setMode] = useState<TaskDecisionKind | null>(null)
  const suggested = useMemo(() => returnDate(request.endDate, request.userId, absences, settings.holidays, settings.workdays), [request, absences, settings])
  const [to, setTo] = useState(suggested)
  const [person, setPerson] = useState('')
  const [busy, setBusy] = useState(false)

  const plan = useMemo(
    () => (mode === 'postpone' && to ? planPostpone(phasesOf(work, c.scope), c, to, settings.holidays, projectCycles, day) : null),
    [mode, to, work, c, settings.holidays, projectCycles, day],
  )
  const people = useMemo(() => {
    if (mode !== 'reassign') return []
    const [from, until] = [c.entry.plannedStart ?? c.due ?? request.startDate, c.due ?? request.endDate].sort()
    const loads = workloads(work, directory, from, until)
    return directory.filter((p) => p.active && p.id !== request.userId).map((p) => {
      const l = loads.get(p.id) ?? { open: 0, inWindow: 0 }
      const away = absences.some((a) => a.userId === p.id && a.startDate <= until && a.endDate >= from)
      return { id: p.id, label: p.name ?? p.email ?? '—', away, load: l,
        sublabel: `${away ? 'também ausente · ' : ''}${l.open} em aberto, ${l.inWindow} nessas datas` }
    }).sort((a, b) => Number(a.away) - Number(b.away) || a.load.inWindow - b.load.inWindow || a.load.open - b.load.open || a.label.localeCompare(b.label, 'pt-BR'))
  }, [mode, work, directory, absences, c, request])
  const chosen = people.find((p) => p.id === person)

  function applyPostpone() {
    if (!plan || plan.blocked) return
    const s = useAppStore.getState()
    const { entry, scope } = c
    // O log de atrasos exige uma tarefa própria: subtarefas ficam de fora. O texto não diz o tipo nem o motivo.
    const isSub = scope.kind === 'project' && phasesOf(work, scope).every((ph) => ph.entries.every((e) => e.id !== entry.id))
    const why = isSub ? undefined : { description: 'Ausência do responsável', responsibility: 'internal' as const, type: 'planning' as const }
    for (const step of plan.steps) {
      if (scope.kind === 'project') s.changeEntryDate(scope.id, entry.id, step.field, step.value, why)
      else if (scope.kind === 'incident') s.changeIncidentEntryDate(scope.id, entry.id, step.field, step.value)
      else s.changeStandaloneTaskDate(entry.id, step.field, step.value)
    }
  }

  function applyReassign() {
    const s = useAppStore.getState()
    const { entry, scope } = c
    const resolver = ownerResolver(directory)
    const name = nameOf(person)
    const next: EntryOwner = { id: crypto.randomUUID(), type: 'member', memberId: person, name, kind: 'executor' }
    // Troca só quem sai; os demais responsáveis e validadores ficam
    const others = entryOwnersOf(entry).filter((o) => !(o.kind !== 'validator' && [request.userId, person].includes(resolver.userIdOf(o) ?? '')))
    const patch: Partial<Entry> = { owners: [next, ...others], responsible: name, responsibleMemberId: person }
    if (scope.kind === 'project') s.updateEntry(scope.id, entry.id, patch)
    else if (scope.kind === 'incident') s.updateIncidentEntry(scope.id, entry.id, patch)
    else {
      s.updateStandaloneTask(entry.id, patch)
      // as outras duas já avisam o novo responsável; tarefa solta não avisa
      if (person !== me) void supabase.from('notifications').insert({ user_id: person, message: `Você foi adicionado como responsável em "${entry.name}"`, link: taskLink({}, entry.id) })
        .then(({ error }) => { if (error) console.error('Falha ao criar notificação:', error.message) })
    }
  }

  async function confirm(kind: TaskDecisionKind) {
    setBusy(true)
    const detail = kind === 'postpone' && plan ? `${plan.from ? `de ${day(plan.from)} ` : ''}para ${day(plan.to)}` : kind === 'reassign' ? `para ${nameOf(person)}` : undefined
    // Registra primeiro: se o banco recusar (ex.: a ausência foi cancelada), a tarefa não muda
    if (await recordDecision(request.id, c.entry, kind, detail)) {
      if (kind === 'postpone') applyPostpone()
      if (kind === 'reassign') applyReassign()
      setMode(null)
    }
    setBusy(false)
  }

  const option = (k: TaskDecisionKind, label: string) => (
    <Button size="xs" variant={mode === k ? 'primary' : 'secondary'} style={mode === k ? undefined : { background: 'var(--surface-card)' }} disabled={busy} onClick={() => (k === 'keep' ? void confirm('keep') : setMode(mode === k ? null : k))}>{label}</Button>
  )

  return (
    <div className="rounded-[var(--radius-lg)] p-3" style={{ background: 'var(--surface-subtle)' }} data-testid="conflict-item">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <p className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>{c.entry.name} {kept && <Badge size="sm" variant="yellow">Mantida nas datas</Badge>}</p>
          <p className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>{scopeName(c)} · {conflictWhen(c, day)}</p>
        </div>
        <div className="flex gap-1.5">
          {option('postpone', 'Adiar')}
          {option('reassign', 'Passar')}
          {!kept && option('keep', 'Manter')}
        </div>
      </div>

      {mode === 'postpone' && (
        <div className="mt-3 space-y-2">
          <div className="flex items-center gap-2 flex-wrap text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            {c.startsInside ? 'Começar em' : 'Novo prazo'}
            <DateField className="!w-44 !bg-[var(--surface-card)]" min={request.endDate} value={to} onChange={setTo} aria-label="Nova data" />
            {to === suggested && <span className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>primeiro dia útil depois da ausência</span>}
          </div>
          {plan?.blocked && <p className="text-[12.5px]" style={{ color: 'var(--color-danger-text)' }}>{plan.blocked}</p>}
          {plan && !plan.blocked && c.startsInside && plan.to !== to && <p className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>O prazo vai para {day(plan.to)}.</p>}
          {plan && !plan.blocked && plan.shifted.length > 0 && (
            <div className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
              <p>{plan.shifted.length === 1 ? 'Muda junto 1 tarefa que depende dela:' : `Mudam juntas ${plan.shifted.length} tarefas que dependem dela:`}</p>
              <ul>{plan.shifted.slice(0, 6).map((s) => <li key={s.id}>· {s.name}: {s.from && s.from !== s.to ? `de ${day(s.from)} ` : ''}para {day(s.to)}</li>)}</ul>
              {plan.shifted.length > 6 && <p>e mais {plan.shifted.length - 6}</p>}
            </div>
          )}
          <Button size="sm" disabled={busy || !plan || !!plan.blocked || to <= request.endDate} onClick={() => confirm('postpone')}>Confirmar adiamento</Button>
        </div>
      )}
      {mode === 'reassign' && (
        <div className="mt-3 space-y-2">
          <SearchableSelect value={person} onChange={setPerson} placeholder="Quem assume?" options={people} style={{ background: 'var(--surface-card)' }} />
          {chosen && <p className="text-[12.5px]" style={{ color: chosen.away ? 'var(--color-warning-text)' : 'var(--text-secondary)' }}>{chosen.label}: {chosen.sublabel}.</p>}
          <Button size="sm" disabled={busy || !person} onClick={() => confirm('reassign')}>Confirmar e avisar a pessoa</Button>
        </div>
      )}
    </div>
  )
}
