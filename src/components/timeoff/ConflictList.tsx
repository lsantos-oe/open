import type { AbsenceConflict } from '@/utils/timeOff'
import type { FormatDay } from '@/utils/timeOff'

export const scopeName = (c: AbsenceConflict) => (c.scope.kind === 'standalone' ? 'Tarefa solta' : c.scope.name)
const TYPE: Record<string, string> = { task: 'Tarefa', milestone: 'Marco', meeting: 'Reunião' }

export function conflictWhen(c: AbsenceConflict, day: FormatDay): string {
  if (c.entry.type !== 'task') return `${TYPE[c.entry.type]} em ${day(c.due!)}`
  if (c.startsInside && c.entry.plannedEnd && c.entry.plannedEnd !== c.entry.plannedStart) return `De ${day(c.entry.plannedStart!)} a ${day(c.entry.plannedEnd)}`
  return c.due ? `Vence em ${day(c.due)}` : ''
}

/** Lista simples, só para avisar (no pedido e antes de aprovar). */
export function ConflictList({ conflicts, day, title }: { conflicts: AbsenceConflict[]; day: FormatDay; title: string }) {
  if (conflicts.length === 0) return null
  return (
    <div className="rounded-[var(--radius-lg)] p-3" style={{ background: 'var(--badge-amber-bg)' }}>
      <p className="text-[13px] font-medium mb-1.5" style={{ color: 'var(--color-warning-text)' }}>{title}</p>
      <ul className="space-y-1">
        {conflicts.slice(0, 8).map((c) => (
          <li key={c.entry.id} className="text-[12.5px] flex gap-2 justify-between" style={{ color: 'var(--text-primary)' }}>
            <span className="truncate">{c.entry.name} <span style={{ color: 'var(--text-tertiary)' }}>· {scopeName(c)}</span></span>
            <span className="shrink-0" style={{ color: 'var(--text-secondary)' }}>{conflictWhen(c, day)}</span>
          </li>
        ))}
      </ul>
      {conflicts.length > 8 && <p className="text-[12px] mt-1" style={{ color: 'var(--text-tertiary)' }}>e mais {conflicts.length - 8}</p>}
    </div>
  )
}
