import { useEffect, useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Field, Select, Textarea } from '@/components/ui/Input'
import { CANCEL_REASONS, CANCEL_REASON_NEEDS_NOTE } from '@/utils/cancelReasons'

interface Props {
  open: boolean
  /** Nomes das tarefas que serão canceladas (para a pessoa conferir). */
  names: string[]
  onConfirm: (reason: string, note: string) => void
  onClose: () => void
}

/** Pede o motivo (lista) e, se quiser, um detalhe. Tarefa cancelada sai do kanban, da tabela e da carga, mas fica
 *  guardada inteira em "Canceladas" e pode ser restaurada. */
export function CancelTasksModal({ open, names, onConfirm, onClose }: Props) {
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  useEffect(() => { if (open) { setReason(''); setNote('') } }, [open])

  const needsNote = reason === CANCEL_REASON_NEEDS_NOTE
  const canConfirm = !!reason && (!needsNote || note.trim().length > 0)
  const many = names.length > 1

  return (
    <Modal
      open={open}
      title={many ? `Cancelar ${names.length} tarefas` : 'Cancelar tarefa'}
      onClose={onClose}
      size="sm"
      footer={
        <div className="flex items-center justify-end gap-2 w-full">
          <Button variant="secondary" onClick={onClose}>Voltar</Button>
          <Button variant="danger" disabled={!canConfirm} onClick={() => onConfirm(reason, note.trim())}>
            {many ? 'Cancelar tarefas' : 'Cancelar tarefa'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>
          {many ? (
            <>
              <p className="mb-1">As tarefas abaixo saem do kanban, da tabela e da carga.</p>
              <ul className="list-disc pl-5 max-h-28 overflow-y-auto" style={{ color: 'var(--text-primary)' }}>
                {names.map((n, i) => <li key={i} className="truncate">{n}</li>)}
              </ul>
            </>
          ) : (
            <p><span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{names[0]}</span> sai do kanban, da tabela e da carga.</p>
          )}
          <p className="mt-2">
            {many ? 'Nada se perde: elas ficam na aba Canceladas, com todos os dados, e podem ser restauradas.' : 'Nada se perde: ela fica na aba Canceladas, com todos os dados, e pode ser restaurada.'}
          </p>
        </div>
        <Field label="Motivo" required>
          <Select value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="" disabled>Escolha o motivo…</option>
            {CANCEL_REASONS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
          </Select>
        </Field>
        <Field label="Detalhe" required={needsNote}>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={needsNote ? 'Explique o motivo' : 'Opcional'} />
        </Field>
      </div>
    </Modal>
  )
}
