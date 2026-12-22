import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Field, Input } from '@/components/ui/Input'
import { useTimeOffStore } from '@/stores/useTimeOffStore'
import type { TimeOffRules } from '@/types/timeOff'
import { fmtDays } from '@/utils/timeOff'

const FIELDS: { key: keyof TimeOffRules; label: string; hint?: string; max: number; mult?: boolean }[] = [
  { key: 'holidayMult', label: 'Feriado (multiplicador)', max: 10, mult: true },
  { key: 'sundayMult', label: 'Domingo (multiplicador)', max: 10, mult: true },
  { key: 'saturdayMult', label: 'Sábado (multiplicador)', max: 10, mult: true },
  { key: 'weekdayMult', label: 'Noite em dia útil (multiplicador)', hint: 'Quem trabalha até umas 22h. Em dia útil, só a noite conta como extra.', max: 10, mult: true },
  { key: 'birthdayDays', label: 'Aniversário (dias)', hint: 'Valor sugerido no lançamento de ajuste por aniversário.', max: 10 },
  { key: 'negativeLimit', label: 'Limite negativo (dias)', hint: 'Até quanto o saldo pode ficar abaixo de zero ao pedir folga.', max: 60 },
]

export function TimeOffRulesForm() {
  const { rules, loadRules, saveRules } = useTimeOffStore()
  const [form, setForm] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  useEffect(() => { void loadRules() }, [loadRules])
  useEffect(() => { if (rules) setForm(Object.fromEntries(FIELDS.map((f) => [f.key, String(rules[f.key])]))) }, [rules])

  if (!rules) return <p className="text-sm text-[var(--text-tertiary)]">Carregando...</p>

  const value = (k: string) => (form[k]?.trim() ? Number(form[k]) : NaN)
  const valid = FIELDS.every((f) => value(f.key) >= 0 && value(f.key) <= f.max)
  const dirty = FIELDS.some((f) => value(f.key) !== rules[f.key])

  async function save() {
    setSaving(true)
    await saveRules(Object.fromEntries(FIELDS.map((f) => [f.key, value(f.key)])) as unknown as TimeOffRules)
    setSaving(false)
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (valid && dirty) void save() }}>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-4">
        {FIELDS.map((f) => (
          <Field key={f.key} label={f.label} hint={f.hint}>
            <Input type="number" min={0} max={f.max} step={f.mult ? 0.25 : 0.5} value={form[f.key] ?? ''} onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))} />
            {f.mult && value(f.key) >= 0 && <p className="text-[11.5px] px-1" style={{ color: 'var(--text-tertiary)' }}>1 período trabalhado = {fmtDays(value(f.key) * 0.5)} de crédito</p>}
          </Field>
        ))}
      </div>
      <Button size="sm" type="submit" disabled={!valid || !dirty || saving}>{saving ? 'Salvando...' : 'Salvar regras'}</Button>
    </form>
  )
}
