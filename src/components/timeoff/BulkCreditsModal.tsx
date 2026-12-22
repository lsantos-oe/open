import { ClipboardEvent, useEffect, useMemo, useState } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { useTimeOffStore } from '@/stores/useTimeOffStore'
import { useToastStore } from '@/stores/useToastStore'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Input'
import { SearchableSelect } from '@/components/ui/SearchableSelect'
import type { TimeOffPeriod } from '@/types/timeOff'
import { fmtSigned } from '@/utils/timeOff'
import { localTodayISO } from '@/utils/closeOut'
import { BulkRow, dayKind, extraCredit, isBlank, newRow, parseDays, rowProblem, rowsFromPaste } from '@/utils/timeOffBulk'
import { amountColor } from './PersonPanel'
import { useTimeOffContext } from './useTimeOffContext'

const PERIODS: { id: string; label: string }[] = [
  { id: 'night', label: 'Noite' }, { id: 'morning', label: 'Manhã' }, { id: 'afternoon', label: 'Tarde' },
  { id: 'morning,afternoon', label: 'Dia inteiro' }, { id: 'morning,night', label: 'Manhã e noite' }, { id: 'afternoon,night', label: 'Tarde e noite' },
  { id: 'morning,afternoon,night', label: 'Dia inteiro e noite' },
]
const MAX_ROWS = 300

/** Vários créditos de uma vez: digitando na tabela ou colando do Excel. */
export function BulkCreditsModal({ onClose }: { onClose: () => void }) {
  const { directory, me, canApprove } = useTimeOffContext()
  const { rules, loadRules, submitMany } = useTimeOffStore()
  const { holidays, workdays, dateFormat } = useAppStore((s) => s.settings)
  const [rows, setRows] = useState<BulkRow[]>(() => [newRow(), newRow(), newRow()])
  const [saving, setSaving] = useState(false)
  const [tried, setTried] = useState(false)
  useEffect(() => { if (!rules) void loadRules() }, [rules, loadRules])

  const people = useMemo(
    () => directory.filter((p) => p.active && canApprove(p.id)).map((p) => ({ id: p.id, name: p.name ?? p.email ?? '—', email: p.email ?? undefined })),
    [directory, canApprove],
  )
  const options = people.map((p) => ({ id: p.id, label: p.name }))
  const filled = rows.filter((r) => !isBlank(r))
  const problems = new Map(filled.map((r) => [r.key, rowProblem(r, holidays, workdays)]))
  const ready = filled.length > 0 && filled.every((r) => !problems.get(r.key))
  const dirty = rows.some((r) => !isBlank(r) || r.reason.trim())

  const change = (key: string, patch: Partial<BulkRow>) => setRows((s) => s.map((r) => (r.key === key ? { ...r, error: undefined, ...patch } : r)))
  const untouched = (r: BulkRow) => !r.userId && !r.unknownName && !r.date && isBlank(r) && !r.reason.trim()

  function close() {
    if (saving || (dirty && !window.confirm('Fechar sem lançar o que está na tabela?'))) return
    onClose()
  }

  function paste(e: ClipboardEvent) {
    const text = e.clipboardData.getData('text/plain')
    if (!text.includes('\t')) return // texto comum: cola normalmente no campo
    e.preventDefault()
    const pasted = rowsFromPaste(text, people, dateFormat)
    const kept = rows.filter((r) => !untouched(r))
    if (kept.length + pasted.length > MAX_ROWS) { useToastStore.getState().addToast(`Cole no máximo ${MAX_ROWS} linhas por vez.`); return }
    setRows([...kept, ...pasted])
    setTried(true)
  }

  function onePerPerson() {
    const have = new Set(rows.map((r) => r.userId))
    setRows((s) => [...s.filter((r) => !untouched(r)), ...people.filter((p) => !have.has(p.id)).map((p) => newRow({ userId: p.id, date: localTodayISO(), reason: 'Saldo inicial' }))])
  }

  async function save() {
    setTried(true)
    if (!ready) return
    setSaving(true)
    const errors = await submitMany(filled.map((r) => (r.mode === 'days'
      ? { userId: r.userId, kind: 'adjustment' as const, startDate: r.date, endDate: r.date, periods: [], amount: parseDays(r.days)!, description: r.reason }
      : { userId: r.userId, kind: 'extra' as const, startDate: r.date, endDate: r.date, periods: r.periods, description: r.reason })))
    setSaving(false)
    const done = errors.filter((x) => x === null).length
    if (done > 0) useToastStore.getState().addToast(`${done} ${done === 1 ? 'lançamento feito' : 'lançamentos feitos'}`, 'success')
    if (done === filled.length) { onClose(); return }
    // Fica só o que o banco recusou, com o motivo: lançar de novo não repete o que já entrou
    useToastStore.getState().addToast(`${filled.length - done} ${filled.length - done === 1 ? 'linha não foi lançada' : 'linhas não foram lançadas'}. Veja o motivo na tabela.`)
    setRows(filled.flatMap((r, i) => (errors[i] === null ? [] : [{ ...r, error: errors[i]! }])))
  }

  return (
    <Modal open size="xl" title="Lançar créditos em tabela" onClose={close} footer={<>
      <span className="flex-1 text-[12.5px] self-center" style={{ color: 'var(--text-tertiary)' }}>Linhas sem dias ou período são ignoradas.</span>
      <Button variant="secondary" onClick={close} disabled={saving}>Cancelar</Button>
      <Button onClick={save} disabled={saving || filled.length === 0}>{saving ? 'Lançando...' : filled.length ? `Lançar ${filled.length}` : 'Lançar'}</Button>
    </>}>
      <div onPaste={paste}>
        <p className="text-[12.5px] mb-3" style={{ color: 'var(--text-secondary)' }}>
          Digite ou cole do Excel, nesta ordem: <strong>pessoa, data, dias ou período, motivo</strong>. Dias somam ou descontam direto (1,5 ou -1). Período (noite, manhã, dia inteiro) entra como trabalho extra, calculado pela regra do dia.
        </p>
        <table className="w-full text-[13px]" style={{ tableLayout: 'fixed' }}>
          <thead><tr style={{ color: 'var(--text-tertiary)' }}>
            {([['Pessoa', '23%'], ['Data', 148], ['Tipo', 128], ['Dias ou período', 142], ['Motivo', undefined], ['', 76], ['', 24]] as const).map(([h, w], i) => <th key={i} className="text-left font-medium pb-1 px-1" style={{ width: w }}>{h}</th>)}
          </tr></thead>
          <tbody>
            {rows.map((r, i) => {
              const problem = r.error ?? ((tried && problems.get(r.key)) || null)
              const credit = isBlank(r) || !rules ? null : r.mode === 'days' ? parseDays(r.days) : r.date && rowProblem({ ...r, userId: 'x', reason: 'x' }, holidays, workdays) === null ? extraCredit(dayKind(r.date, holidays, workdays), r.periods.length, rules) : null
              const n = i + 1
              return (
                <tr key={r.key} data-testid="bulk-row" className="align-top">
                  <td className="p-1"><SearchableSelect value={r.userId} onChange={(userId) => change(r.key, { userId, unknownName: undefined })} options={options} placeholder={r.unknownName ?? 'Escolha'} />
                    {problem && <p className="text-[11.5px] px-1 pt-0.5" style={{ color: 'var(--color-danger-text)' }}>{problem}</p>}
                    {!problem && r.userId === me && r.mode === 'extra' && <p className="text-[11.5px] px-1 pt-0.5" style={{ color: 'var(--text-tertiary)' }}>Seu: fica para aprovação</p>}</td>
                  <td className="p-1"><Input type="date" className="!px-3" value={r.date} onChange={(e) => change(r.key, { date: e.target.value })} aria-label={`Data, linha ${n}`} /></td>
                  <td className="p-1"><Select className="!pl-3" value={r.mode} onChange={(e) => change(r.key, { mode: e.target.value as BulkRow['mode'], periods: e.target.value === 'extra' ? ['night'] : [] })} aria-label={`Tipo, linha ${n}`}>
                    <option value="days">Ajuste</option><option value="extra">Extra</option></Select></td>
                  <td className="p-1">{r.mode === 'days'
                    ? <Input inputMode="decimal" value={r.days} onChange={(e) => change(r.key, { days: e.target.value })} placeholder="Ex: 1,5" aria-label={`Dias, linha ${n}`} />
                    : <Select className="!pl-3" value={r.periods.join(',')} onChange={(e) => change(r.key, { periods: e.target.value.split(',') as TimeOffPeriod[] })} aria-label={`Período, linha ${n}`}>{PERIODS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</Select>}</td>
                  <td className="p-1"><Input value={r.reason} maxLength={2000} onChange={(e) => change(r.key, { reason: e.target.value })} aria-label={`Motivo, linha ${n}`} /></td>
                  <td className="p-1 pt-3 text-right font-medium whitespace-nowrap" style={{ color: amountColor(credit ?? 0) }}>{credit !== null && fmtSigned(credit)}</td>
                  <td className="pt-2.5 text-center"><button onClick={() => setRows((s) => s.filter((x) => x.key !== r.key))} aria-label={`Remover linha ${n}`} style={{ color: 'var(--text-tertiary)', fontSize: 16 }}>×</button></td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <div className="flex gap-2 mt-2">
          <Button size="sm" variant="ghost" onClick={() => setRows((s) => [...s, newRow({ date: s[s.length - 1]?.date ?? '' })])}>+ Linha</Button>
          <Button size="sm" variant="ghost" onClick={onePerPerson}>Uma linha por pessoa</Button>
        </div>
      </div>
    </Modal>
  )
}
