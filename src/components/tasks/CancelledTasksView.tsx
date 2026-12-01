import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/store/useAppStore'
import { useToastStore } from '@/stores/useToastStore'
import { CancelledTask, EntryStatus } from '@/types'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Input'
import { SelectionBar } from '@/components/ui/SelectionBar'
import { getStatusStyle } from '@/components/StatusBadge'
import { cancelReasonLabel, CANCEL_REASONS } from '@/utils/cancelReasons'
import { entryOwnersOf } from '@/utils/involvement'
import { entryClientIds } from '@/utils/entryClients'

const RESTORE_STATUSES: EntryStatus[] = ['pending', 'todo', 'in_progress', 'validation', 'done', 'blocked']

const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('pt-BR')

interface Props {
  /** Canceladas já filtradas pela busca da página. */
  items: CancelledTask[]
}

/** A parte separada das tarefas canceladas: tudo preservado, com restauração de uma ou várias — para a etapa em que
 *  estavam ou para outra à escolha. */
export function CancelledTasksView({ items }: Props) {
  const { t } = useTranslation()
  const { projects, archivedProjects, incidents, clients, teamDirectory, restoreTasks } = useAppStore()
  const { addToast } = useToastStore()
  const [reasonFilter, setReasonFilter] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [target, setTarget] = useState<'original' | EntryStatus>('original')

  const rows = useMemo(
    () => items.filter((c) => !reasonFilter || c.entry.cancellation?.reason === reasonFilter),
    [items, reasonFilter],
  )

  const statusLabel = (s: EntryStatus) => t(`entry.${s}` as never)
  const originOf = (c: CancelledTask): string => {
    if (c.projectId) return projects.find((p) => p.id === c.projectId)?.name ?? archivedProjects.find((p) => p.id === c.projectId)?.name ?? 'Projeto arquivado'
    if (c.incidentId) return incidents.find((i) => i.id === c.incidentId)?.title ?? 'Incidente'
    const names = entryClientIds(c.entry).map((id) => clients.find((cl) => cl.id === id)?.name).filter(Boolean)
    return names.length > 0 ? names.join(', ') : 'Tarefa solta'
  }
  const whoCancelled = (id?: string) => (id ? teamDirectory.find((p) => p.id === id)?.name : undefined) ?? '—'

  const allChecked = rows.length > 0 && rows.every((c) => selected.has(c.entry.id))
  const toggle = (id: string) => setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const toggleAll = () => setSelected(allChecked ? new Set() : new Set(rows.map((c) => c.entry.id)))

  function restore(ids: string[], to: 'original' | EntryStatus) {
    restoreTasks(ids, to)
    setSelected(new Set())
    setTarget('original')
    addToast(ids.length === 1 ? 'Tarefa restaurada.' : `${ids.length} tarefas restauradas.`, 'success')
  }

  if (items.length === 0) {
    return (
      <div className="oe-card px-6 py-12 text-center">
        <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Nenhuma tarefa cancelada</p>
        <p className="text-[13px] mt-1" style={{ color: 'var(--text-tertiary)' }}>
          Ao cancelar uma tarefa, ela sai do kanban, da tabela e da carga e fica aqui, com todos os dados, para ser restaurada quando quiser.
        </p>
      </div>
    )
  }

  const th = 'text-left px-3 py-2 text-xs font-medium'
  return (
    <>
      <div className="flex items-center gap-2 mb-3">
        <Select value={reasonFilter} onChange={(e) => setReasonFilter(e.target.value)} wrapperClassName="w-60">
          <option value="">Todos os motivos</option>
          {CANCEL_REASONS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
        </Select>
        <span className="text-xs tabular-nums" style={{ color: 'var(--text-tertiary)' }}>{rows.length} cancelada{rows.length !== 1 ? 's' : ''}</span>
      </div>

      <div className="oe-card overflow-hidden overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr style={{ background: 'var(--surface-subtle)' }}>
              <th className="w-8 px-3 py-2">
                <input type="checkbox" className="rounded border-[var(--border-default)] accent-[var(--text-primary)]" checked={allChecked} onChange={toggleAll} aria-label="Selecionar todas" />
              </th>
              <th className={th} style={{ color: 'var(--text-tertiary)' }}>Tarefa</th>
              <th className={th} style={{ color: 'var(--text-tertiary)' }}>Origem</th>
              <th className={th} style={{ color: 'var(--text-tertiary)' }}>Era</th>
              <th className={th} style={{ color: 'var(--text-tertiary)' }}>Motivo</th>
              <th className={th} style={{ color: 'var(--text-tertiary)' }}>Cancelada</th>
              <th className="w-24 px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const e = c.entry
              const can = e.cancellation!
              const owners = entryOwnersOf(e).map((o) => o.name).join(', ')
              return (
                <tr key={e.id} className="border-t align-top" style={{ borderColor: 'var(--border-default)' }}>
                  <td className="px-3 py-2">
                    <input type="checkbox" className="rounded border-[var(--border-default)] accent-[var(--text-primary)]" checked={selected.has(e.id)} onChange={() => toggle(e.id)} aria-label={`Selecionar ${e.name}`} />
                  </td>
                  <td className="px-3 py-2 min-w-[220px]">
                    <div className="font-medium" style={{ color: 'var(--text-primary)' }}>{e.name}</div>
                    {owners && <div className="text-xs mt-0.5" style={{ color: 'var(--text-tertiary)' }}>{owners}</div>}
                  </td>
                  <td className="px-3 py-2 text-[13px]" style={{ color: 'var(--text-secondary)' }}>{originOf(c)}</td>
                  <td className="px-3 py-2">
                    <span className="inline-block text-[11.5px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap" style={getStatusStyle(can.fromStatus)}>{statusLabel(can.fromStatus)}</span>
                  </td>
                  <td className="px-3 py-2 text-[13px] min-w-[180px]" style={{ color: 'var(--text-secondary)' }}>
                    <div style={{ color: 'var(--text-primary)' }}>{cancelReasonLabel(can.reason)}</div>
                    {can.note && <div className="text-xs mt-0.5 whitespace-pre-wrap" style={{ color: 'var(--text-tertiary)' }}>{can.note}</div>}
                  </td>
                  <td className="px-3 py-2 text-[13px] whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                    {fmtDay(can.at)}
                    <div className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{whoCancelled(can.byId)}</div>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Button variant="secondary" size="xs" onClick={() => restore([e.id], 'original')}>Restaurar</Button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <SelectionBar count={selected.size} onClear={() => setSelected(new Set())}>
        <span className="text-xs opacity-70">Restaurar para</span>
        <Select value={target} onChange={(e) => setTarget(e.target.value as 'original' | EntryStatus)} className="!py-1.5">
          <option value="original">A etapa em que estava</option>
          {RESTORE_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
        </Select>
        <button
          onClick={() => restore([...selected], target)}
          className="text-xs px-2.5 py-1 rounded-[var(--radius-md)] font-medium"
          style={{ background: 'rgba(255,255,255,0.22)' }}
        >
          Restaurar {selected.size > 1 ? `${selected.size} tarefas` : 'tarefa'}
        </button>
      </SelectionBar>
    </>
  )
}
