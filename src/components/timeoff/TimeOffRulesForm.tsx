import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { useTimeOffStore } from '@/stores/useTimeOffStore'
import type { TimeOffRules } from '@/types/timeOff'
import { fmtDays } from '@/utils/timeOff'

interface RuleField { key: keyof TimeOffRules; label: string; hint?: string; max: number; mult?: boolean }

const GROUPS: { title: string; description: string; fields: RuleField[] }[] = [
  {
    title: 'Trabalho extra',
    description: 'Quantas vezes vale cada período (manhã, tarde ou noite) trabalhado.',
    fields: [
      { key: 'holidayMult', label: 'Feriado', max: 10, mult: true },
      { key: 'sundayMult', label: 'Domingo', max: 10, mult: true },
      { key: 'saturdayMult', label: 'Sábado', max: 10, mult: true },
      { key: 'weekdayMult', label: 'Noite em dia útil', hint: 'o horário normal não conta', max: 10, mult: true },
    ],
  },
  {
    title: 'Saldo',
    description: 'Bônus e limite para pedir folga.',
    fields: [
      { key: 'birthdayDays', label: 'Aniversário', hint: 'Crédito sugerido no ajuste por aniversário', max: 10 },
      { key: 'negativeLimit', label: 'Limite negativo', hint: 'Quanto o saldo pode ficar abaixo de zero', max: 60 },
    ],
  },
]
const FIELDS = GROUPS.flatMap((g) => g.fields)

/** Regras de créditos: uma linha por regra. A barra de salvar só aparece quando algo mudou. */
export function TimeOffRulesForm() {
  const { rules, loadRules, saveRules } = useTimeOffStore()
  const [form, setForm] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  const reset = (r: TimeOffRules) => setForm(Object.fromEntries(FIELDS.map((f) => [f.key, String(r[f.key])])))
  useEffect(() => { void loadRules() }, [loadRules])
  useEffect(() => { if (rules) reset(rules) }, [rules])

  if (!rules) return <p className="text-sm text-[var(--text-tertiary)]">Carregando...</p>

  const value = (k: string) => (form[k]?.trim() ? Number(form[k]) : NaN)
  const isValid = (f: RuleField) => value(f.key) >= 0 && value(f.key) <= f.max
  const valid = FIELDS.every(isValid)
  const dirty = FIELDS.some((f) => f.key in form && value(f.key) !== rules[f.key])

  async function save() {
    setSaving(true)
    await saveRules(Object.fromEntries(FIELDS.map((f) => [f.key, value(f.key)])) as unknown as TimeOffRules)
    setSaving(false)
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (valid && dirty) void save() }}>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {GROUPS.map((g) => (
          <section key={g.title} className="oe-card p-6">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">{g.title}</h2>
            <p className="text-xs mt-0.5 mb-3 text-[var(--text-tertiary)]">{g.description}</p>
            <div className="divide-y divide-[var(--border-default)]">
              {g.fields.map((f) => (
                <label key={f.key} className="flex items-center gap-4 py-3 last:pb-0">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] text-[var(--text-primary)]">{f.label}</span>
                    <span className="block text-xs mt-0.5" style={{ color: isValid(f) ? 'var(--text-tertiary)' : 'var(--color-danger-text)' }}>
                      {!isValid(f) ? `Use um valor de 0 a ${f.max}` : f.mult ? `1 período vale ${fmtDays(value(f.key) * 0.5)}${f.hint ? `; ${f.hint}` : ''}` : f.hint}
                    </span>
                  </span>
                  <span className="flex items-center gap-2 shrink-0">
                    <Input
                      type="number" min={0} max={f.max} step={f.mult ? 0.25 : 0.5}
                      className="oe-no-spin text-center" style={{ width: 72, paddingLeft: 8, paddingRight: 8 }}
                      value={form[f.key] ?? ''}
                      onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))}
                    />
                    <span className="text-xs text-[var(--text-tertiary)]" style={{ width: 32 }}>{f.mult ? 'vezes' : 'dias'}</span>
                  </span>
                </label>
              ))}
            </div>
          </section>
        ))}
      </div>
      <div className="flex items-center gap-2 mt-4" style={{ minHeight: 32 }}>
        <p className="flex-1 text-xs text-[var(--text-tertiary)]">Mudanças valem para os próximos pedidos. O que já foi lançado não muda.</p>
        {dirty && <>
          <Button size="sm" type="button" variant="ghost" onClick={() => reset(rules)}>Descartar</Button>
          <Button size="sm" type="submit" disabled={!valid || saving}>{saving ? 'Salvando...' : 'Salvar regras'}</Button>
        </>}
      </div>
    </form>
  )
}
