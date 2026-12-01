import { useEffect, useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useToastStore } from '@/stores/useToastStore'
import { useAppStore } from '@/store/useAppStore'
import { useEntryOpenerStore } from '@/stores/useEntryOpenerStore'
import EntryModal from '@/components/plan/EntryModal'
import IncidentEntryModal from '@/components/plan/IncidentEntryModal'
import type { Entry } from '@/types'

type Located =
  | { scope: 'project'; projectId: string; phaseId: string; entry: Entry }
  | { scope: 'incident'; incidentId: string; entry: Entry }
  | { scope: 'standalone'; entry: Entry }

/** Procura a tarefa (ou subtarefa) em projetos, incidentes e tarefas soltas. */
export function locateEntry(
  entryId: string,
  data: { projects: ReturnType<typeof useAppStore.getState>['projects']; incidents: ReturnType<typeof useAppStore.getState>['incidents']; standaloneTasks: Entry[] },
): Located | null {
  for (const p of data.projects) {
    for (const ph of p.phases) {
      for (const e of ph.entries) {
        if (e.id === entryId) return { scope: 'project', projectId: p.id, phaseId: ph.id, entry: e }
        const sub = e.subtasks.find((s) => s.id === entryId)
        if (sub) return { scope: 'project', projectId: p.id, phaseId: ph.id, entry: sub }
      }
    }
  }
  for (const i of data.incidents) {
    const e = i.entries.find((x) => x.id === entryId)
    if (e) return { scope: 'incident', incidentId: i.id, entry: e }
  }
  const solta = data.standaloneTasks.find((e) => e.id === entryId)
  return solta ? { scope: 'standalone', entry: solta } : null
}

/** Host do modal de tarefa aberto por fora da tela de tarefas (Command+K). Fica no Layout. */
export function GlobalEntryModal() {
  const entryId = useEntryOpenerStore((s) => s.entryId)
  const close = useEntryOpenerStore((s) => s.close)
  const { projects, incidents, standaloneTasks, changeEntryDate, cancelledTasks } = useAppStore()
  const navigate = useNavigate()

  // Link direto para uma tarefa (?task=<id>), como o das notificações: abre o modal por cima da página. Com
  // &comment=<id>, a conversa rola até esse comentário e o destaca.
  // O id fica guardado até os dados carregarem; os parâmetros saem da URL para não reabrir ao recarregar/voltar.
  const [searchParams, setSearchParams] = useSearchParams()
  const taskParam = searchParams.get('task')
  const commentParam = searchParams.get('comment')
  useEffect(() => {
    if (!taskParam) return
    useEntryOpenerStore.getState().open(taskParam, commentParam ?? undefined)
    const next = new URLSearchParams(searchParams)
    next.delete('task')
    next.delete('comment')
    setSearchParams(next, { replace: true })
  }, [taskParam]) // eslint-disable-line react-hooks/exhaustive-deps

  const located = useMemo(
    () => (entryId ? locateEntry(entryId, { projects, incidents, standaloneTasks }) : null),
    [entryId, projects, incidents, standaloneTasks],
  )
  // Link para uma tarefa que foi cancelada (notificação antiga, código colado…): leva à aba Canceladas em vez de não abrir nada.
  const wasCancelled = !!entryId && !located && cancelledTasks.some((c) => c.entry.id === entryId)
  useEffect(() => {
    if (!wasCancelled) return
    close()
    useToastStore.getState().addToast('Esta tarefa foi cancelada. Ela está na aba Canceladas.', 'info')
    navigate('/tasks?view=cancelled')
  }, [wasCancelled]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!entryId || !located) return null

  if (located.scope === 'incident') {
    return <IncidentEntryModal open mode="edit" incidentId={located.incidentId} entry={located.entry} onClose={close} />
  }
  if (located.scope === 'project') {
    return (
      <EntryModal
        open
        mode="edit"
        entry={located.entry}
        entryProjectId={located.projectId}
        entryPhaseId={located.phaseId}
        allowStandalone
        onClose={close}
        // Fora do Plano não há o diálogo de justificativa de atraso: a data é aplicada direto.
        onRequestDateChange={(e, field, value) => changeEntryDate(located.projectId, e.id, field, value)}
      />
    )
  }
  return <EntryModal open mode="edit" entry={located.entry} allowStandalone onClose={close} />
}
