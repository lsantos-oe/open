import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Input'
import { useAppStore } from '@/store/useAppStore'
import { localTodayISO } from '@/utils/closeOut'
import {
  HEALTH_COLOR, PHASE_HEALTHS, PHASE_SIDES, PHASE_SITUATIONS, STALE_STATUS_DAYS, daysSince, suggestPhaseHealth,
} from '@/utils/phaseStatus'
import type { PhaseHealth, PhaseSide, PhaseSituation, Project } from '@/types'

interface Draft {
  health?: PhaseHealth
  situation?: PhaseSituation
  summary: string
  nextStep: string
  withWhom: PhaseSide[]
}

interface Props {
  project: Project
  /** Frente que a pessoa abriu pelo cabeçalho: a tela rola até ela. */
  focusPhaseId?: string
  onClose: () => void
}

/** Retrato de cada frente (fase) para o status report: saúde, situação, resumo, próximo passo e com quem está. */
export default function PhaseStatusModal({ project, focusPhaseId, onClose }: Props) {
  const { t } = useTranslation()
  const updatePhaseStatus = useAppStore((s) => s.updatePhaseStatus)
  const teamDirectory = useAppStore((s) => s.teamDirectory)
  const phases = project.phases.filter((p) => !p.isUnassigned)
  const today = localTodayISO()
  const focusRef = useRef<HTMLDivElement | null>(null)

  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => Object.fromEntries(phases.map((ph) => [ph.id, {
    health: ph.statusInfo?.health,
    situation: ph.statusInfo?.situation,
    summary: ph.statusInfo?.summary ?? '',
    nextStep: ph.statusInfo?.nextStep ?? '',
    withWhom: ph.statusInfo?.withWhom ?? [],
  }])))

  useEffect(() => { focusRef.current?.scrollIntoView({ block: 'center' }) }, [])

  const set = (id: string, patch: Partial<Draft>) => setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }))
  const toggleSide = (id: string, side: PhaseSide) => setDrafts((d) => {
    const cur = d[id].withWhom
    return { ...d, [id]: { ...d[id], withWhom: cur.includes(side) ? cur.filter((x) => x !== side) : [...cur, side] } }
  })

  const same = (a: Draft, ph: typeof phases[number]) => {
    const s = ph.statusInfo
    return a.health === s?.health && a.situation === s?.situation && a.summary.trim() === (s?.summary ?? '').trim()
      && a.nextStep.trim() === (s?.nextStep ?? '').trim() && a.withWhom.join(',') === (s?.withWhom ?? []).join(',')
  }

  function save() {
    for (const ph of phases) {
      const d = drafts[ph.id]
      if (!d || same(d, ph)) continue
      updatePhaseStatus(project.id, ph.id, {
        health: d.health, situation: d.situation, summary: d.summary.trim() || undefined,
        nextStep: d.nextStep.trim() || undefined, withWhom: d.withWhom.length ? d.withWhom : undefined,
      })
    }
    onClose()
  }

  const who = (id?: string) => teamDirectory.find((p) => p.id === id)?.name ?? '—'
  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('pt-BR')
  const labelCls = 'text-[12px] font-[500] text-[var(--text-tertiary)] uppercase tracking-wide mb-1.5'

  return (
    <Modal
      open
      title={t('phaseStatus.title')}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('actions.cancel')}</Button>
          <Button onClick={save}>{t('phaseStatus.save')}</Button>
        </>
      }
    >
      <p className="text-[12.5px] mb-4" style={{ color: 'var(--text-tertiary)' }}>{t('phaseStatus.intro')}</p>
      {phases.length === 0 && <p className="text-[13px]" style={{ color: 'var(--text-tertiary)' }}>{t('phaseStatus.empty')}</p>}
      <div className="space-y-4">
        {phases.map((ph, i) => {
          const d = drafts[ph.id]
          if (!d) return null
          const suggestion = suggestPhaseHealth(ph, today)
          const info = ph.statusInfo
          const stale = info?.updatedAt ? daysSince(info.updatedAt) : undefined
          return (
            <div key={ph.id} ref={ph.id === focusPhaseId ? focusRef : undefined}
              className="rounded-[var(--radius-lg)] p-4 space-y-3"
              style={{ background: 'var(--surface-subtle)', outline: ph.id === focusPhaseId ? '2px solid var(--text-primary)' : 'none' }}>
              <p className="text-[13px] font-[600]" style={{ color: 'var(--text-primary)' }}>{i + 1}. {ph.name}</p>

              <div>
                <p className={labelCls}>{t('phaseStatus.health')}</p>
                <div className="flex flex-wrap items-center gap-2">
                  {PHASE_HEALTHS.map((h) => {
                    const on = d.health === h
                    return (
                      <button key={h} type="button" onClick={() => set(ph.id, { health: on ? undefined : h })}
                        className="inline-flex items-center gap-2 px-3 py-1 text-[12.5px] transition-colors"
                        style={{ borderRadius: 'var(--radius-pill)', background: on ? 'var(--text-primary)' : 'var(--surface-card)', color: on ? 'var(--surface-card)' : 'var(--text-secondary)', border: '1px solid var(--border-default)' }}>
                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: HEALTH_COLOR[h] }} />
                        {t(`report.health_${h}`)}
                      </button>
                    )
                  })}
                  {suggestion.health !== d.health && (
                    <span className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>
                      {t('phaseStatus.suggest', { health: t(`report.health_${suggestion.health}`).toLowerCase(), reason: t(`phaseStatus.${suggestion.reasonKey}`) })}{' '}
                      <button type="button" className="underline" onClick={() => set(ph.id, { health: suggestion.health })}>{t('phaseStatus.useSuggestion')}</button>
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className={labelCls}>{t('phaseStatus.situation')}</p>
                  <Select value={d.situation ?? ''} onChange={(e) => set(ph.id, { situation: (e.target.value || undefined) as PhaseSituation | undefined })}>
                    <option value="">{t('phaseStatus.none')}</option>
                    {PHASE_SITUATIONS.map((s) => <option key={s} value={s}>{t(`report.sit_${s}`)}</option>)}
                  </Select>
                </div>
                <div>
                  <p className={labelCls}>{t('phaseStatus.withWhom')}</p>
                  <div className="flex flex-wrap gap-2" title={t('phaseStatus.withWhomHint')}>
                    {PHASE_SIDES.map((side) => {
                      const pos = d.withWhom.indexOf(side)
                      const on = pos >= 0
                      return (
                        <button key={side} type="button" onClick={() => toggleSide(ph.id, side)}
                          className="inline-flex items-center gap-1.5 px-3 py-1 text-[12.5px] transition-colors"
                          style={{ borderRadius: 'var(--radius-pill)', background: on ? 'var(--text-primary)' : 'var(--surface-card)', color: on ? 'var(--surface-card)' : 'var(--text-secondary)', border: '1px solid var(--border-default)' }}>
                          {on && <span className="text-[11px] opacity-80">{pos + 1}</span>}
                          {t(`report.side_${side}`)}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>

              <div>
                <p className={labelCls}>{t('phaseStatus.summary')}</p>
                <Input value={d.summary} maxLength={160} onChange={(e) => set(ph.id, { summary: e.target.value })} />
              </div>
              <div>
                <p className={labelCls}>{t('phaseStatus.nextStep')}</p>
                <Input value={d.nextStep} maxLength={300} onChange={(e) => set(ph.id, { nextStep: e.target.value })} />
              </div>

              {info?.updatedAt && (
                <p className="text-[12px]" style={{ color: stale !== undefined && stale >= STALE_STATUS_DAYS ? 'var(--color-warning-text)' : 'var(--text-tertiary)' }}>
                  {t('phaseStatus.updated', { date: fmtDate(info.updatedAt), who: who(info.updatedBy) })}
                  {stale !== undefined && stale >= STALE_STATUS_DAYS && ` · ${t('phaseStatus.stale', { count: stale })}`}
                </p>
              )}
            </div>
          )
        })}
      </div>
    </Modal>
  )
}
