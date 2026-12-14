import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { v4 as uuid } from 'uuid'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Input, Select, Textarea } from '@/components/ui/Input'
import { useAppStore } from '@/store/useAppStore'
import type { Project } from '@/types'
import {
  ReportConfig, DEFAULT_REPORT_CONFIG, SectionKey, defaultHeaderWidgets, normalizeReportConfig,
} from '@/utils/statusReport'

interface Props {
  project: Project
  onGenerate: (config: ReportConfig) => void
  onGenerateLink: (config: ReportConfig) => void
  onClose: () => void
}

const storageKey = (projectId: string) => `reportConfig_${projectId}`

function loadLast(projectId: string): ReportConfig {
  try {
    const raw = localStorage.getItem(storageKey(projectId))
    if (raw) return normalizeReportConfig(JSON.parse(raw))
  } catch { /* configuração ilegível: volta ao padrão */ }
  return structuredClone(DEFAULT_REPORT_CONFIG)
}

/** O que fica guardado (último usado e modelos): tudo menos o comentário do período, que é de cada report. */
const withoutComment = (c: ReportConfig): ReportConfig => ({ ...c, comment: '' })

const SECTION_LABEL_KEY: Record<SectionKey, string> = {
  comment: 'report.cfgComment',
  summary: 'report.secSummary',
  phaseStatus: 'report.secPhaseStatus',
  overview: 'report.secOverview',
  team: 'report.secTeam',
  charter: 'report.secCharter',
  milestones: 'report.secMilestones',
  openPoints: 'report.secOpenPoints',
  notes: 'report.secNotes',
  plan: 'report.secPlan',
  delayLog: 'report.secDelayLog',
  risks: 'report.secRisks',
}

const heading = 'text-[13px] font-[500] text-[var(--text-tertiary)] uppercase tracking-wide mb-2.5'
const labelCls = 'text-[13px] text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] transition-colors'
const checkCls = 'w-3.5 h-3.5 rounded accent-[var(--text-primary)]'

export default function ReportConfigModal({ project, onGenerate, onGenerateLink, onClose }: Props) {
  const { t } = useTranslation()
  const saveReportModel = useAppStore((s) => s.saveReportModel)
  const deleteReportModel = useAppStore((s) => s.deleteReportModel)
  const [config, setConfig] = useState<ReportConfig>(() => loadLast(project.id))
  const [modelId, setModelId] = useState('') // '' = último usado
  const [namingModel, setNamingModel] = useState(false)
  const [modelName, setModelName] = useState('')
  const [modelMsg, setModelMsg] = useState<{ text: string; error: boolean } | null>(null)

  const models = project.reportModels ?? []
  const phases = useMemo(() => project.phases.filter((p) => !p.isUnassigned), [project.phases])

  const patch = (p: Partial<ReportConfig>) => setConfig((prev) => ({ ...prev, ...p }))

  function toggleSection(key: SectionKey) {
    setConfig((prev) => ({ ...prev, sections: { ...prev.sections, [key]: !prev.sections[key] } }))
  }
  function toggleColumn(key: keyof ReportConfig['planColumns']) {
    setConfig((prev) => ({ ...prev, planColumns: { ...prev.planColumns, [key]: !prev.planColumns[key] } }))
  }
  function toggleHeader(key: keyof ReportConfig['header']) {
    setConfig((prev) => ({ ...prev, header: { ...prev.header, [key]: !prev.header[key] } }))
  }

  /** Trocar de layout leva o cabeçalho do novo layout, a menos que a pessoa já tenha mexido nos widgets. */
  function changeLayout(layout: ReportConfig['layout']) {
    setConfig((prev) => {
      const untouched = (Object.keys(prev.header) as (keyof ReportConfig['header'])[])
        .every((k) => prev.header[k] === defaultHeaderWidgets(prev.layout)[k])
      return { ...prev, layout, header: untouched ? defaultHeaderWidgets(layout) : prev.header }
    })
  }

  function move(key: string, dir: -1 | 1) {
    setConfig((prev) => {
      const i = prev.order.indexOf(key)
      const j = i + dir
      if (i < 0 || j < 0 || j >= prev.order.length) return prev
      const order = [...prev.order]
      ;[order[i], order[j]] = [order[j], order[i]]
      return { ...prev, order }
    })
  }

  function addBlock() {
    const id = uuid()
    setConfig((prev) => ({ ...prev, blocks: [...prev.blocks, { id, title: '', text: '' }], order: [...prev.order, `block:${id}`] }))
  }
  function updateBlock(id: string, p: { title?: string; text?: string }) {
    setConfig((prev) => ({ ...prev, blocks: prev.blocks.map((b) => (b.id === id ? { ...b, ...p } : b)) }))
  }
  function removeBlock(id: string) {
    setConfig((prev) => ({ ...prev, blocks: prev.blocks.filter((b) => b.id !== id), order: prev.order.filter((k) => k !== `block:${id}`) }))
  }

  function toggleFront(id: string) {
    setConfig((prev) => {
      const current = new Set(prev.phaseIds ?? phases.map((p) => p.id))
      if (current.has(id)) current.delete(id); else current.add(id)
      return { ...prev, phaseIds: current.size === phases.length ? null : [...current] }
    })
  }

  function applyModel(id: string) {
    setModelId(id)
    setModelMsg(null)
    if (!id) return
    const model = models.find((m) => m.id === id)
    if (model) setConfig((prev) => ({ ...normalizeReportConfig(model.config), comment: prev.comment }))
  }

  async function handleSaveModel(overwriteId?: string) {
    setModelMsg(null)
    try {
      const name = overwriteId ? (models.find((m) => m.id === overwriteId)?.name ?? '') : modelName
      const saved = await saveReportModel(project.id, name, withoutComment(config) as unknown as Record<string, unknown>, overwriteId)
      setModelId(saved.id)
      setNamingModel(false)
      setModelName('')
      setModelMsg({ text: t('report.cfgModelSaved'), error: false })
    } catch (e) {
      setModelMsg({ text: e instanceof Error ? e.message : String(e), error: true })
    }
  }

  async function handleDeleteModel() {
    if (!modelId || !confirm(t('report.cfgModelDeleteConfirm'))) return
    try {
      await deleteReportModel(project.id, modelId)
      setModelId('')
      setModelMsg(null)
    } catch (e) {
      setModelMsg({ text: e instanceof Error ? e.message : String(e), error: true })
    }
  }

  function remember() {
    try { localStorage.setItem(storageKey(project.id), JSON.stringify(withoutComment(config))) } catch { /* sem armazenamento: segue */ }
  }
  const handleGenerate = () => { remember(); onGenerate(config) }
  const handleGenerateLink = () => { remember(); onGenerateLink(config) }

  const planColumns: { key: keyof ReportConfig['planColumns']; label: string }[] = [
    { key: 'type', label: t('report.type') },
    { key: 'responsible', label: t('report.responsible') },
    { key: 'deps', label: t('report.colDeps') },
    { key: 'plannedStart', label: t('report.colPlannedStart') },
    { key: 'plannedEnd', label: t('report.colPlannedEnd') },
    { key: 'baselineStart', label: t('report.colBaselineStart') },
    { key: 'baselineEnd', label: t('report.colBaselineEnd') },
    { key: 'variance', label: t('report.variance') },
    { key: 'duration', label: t('report.duration') },
    { key: 'status', label: t('report.status') },
  ]

  const headerWidgets: { key: keyof ReportConfig['header']; label: string }[] = [
    { key: 'client', label: t('report.hdrClient') },
    { key: 'leader', label: t('report.hdrLeader') },
    { key: 'dev', label: t('report.hdrDev') },
    { key: 'status', label: t('report.hdrStatus') },
    { key: 'duration', label: t('report.hdrDuration') },
    { key: 'variance', label: t('report.hdrVariance') },
    { key: 'projectedEnd', label: t('report.hdrProjectedEnd') },
    { key: 'generatedDate', label: t('report.hdrDate') },
  ]

  const exposesOperation = config.sections.openPoints || config.sections.notes || config.sections.overview
  const selectedFronts = new Set(config.phaseIds ?? phases.map((p) => p.id))

  const arrows = (key: string) => (
    <span className="inline-flex gap-0.5 shrink-0">
      <button type="button" title={t('report.cfgMoveUp')} aria-label={t('report.cfgMoveUp')} onClick={() => move(key, -1)} disabled={config.order.indexOf(key) === 0}
        className="w-6 h-6 rounded text-[13px] text-[var(--text-tertiary)] hover:bg-[var(--surface-subtle)] disabled:opacity-30">↑</button>
      <button type="button" title={t('report.cfgMoveDown')} aria-label={t('report.cfgMoveDown')} onClick={() => move(key, 1)} disabled={config.order.indexOf(key) === config.order.length - 1}
        className="w-6 h-6 rounded text-[13px] text-[var(--text-tertiary)] hover:bg-[var(--surface-subtle)] disabled:opacity-30">↓</button>
    </span>
  )

  return (
    <Modal
      open
      title={t('report.configTitle')}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('actions.cancel')}</Button>
          <Button variant="secondary" onClick={handleGenerateLink}>{t('report.generateLinkBtn')}</Button>
          <Button onClick={handleGenerate}>{t('report.generatePdf')}</Button>
        </>
      }
    >
      <div className="space-y-5">
        {/* Modelo */}
        <div>
          <p className={heading}>{t('report.cfgModel')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Select wrapperClassName="min-w-[220px]" value={modelId} onChange={(e) => applyModel(e.target.value)}>
              <option value="">{t('report.cfgModelLast')}</option>
              {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
            {modelId && <Button variant="secondary" onClick={() => handleSaveModel(modelId)}>{t('report.cfgModelUpdate')}</Button>}
            {modelId && <Button variant="secondary" onClick={handleDeleteModel}>{t('report.cfgModelDelete')}</Button>}
            {!namingModel && <Button variant="secondary" onClick={() => { setNamingModel(true); setModelMsg(null) }}>{t('report.cfgModelSave')}</Button>}
          </div>
          {namingModel && (
            <div className="flex items-center gap-2 mt-2">
              <Input autoFocus value={modelName} maxLength={80} placeholder={t('report.cfgModelName')} onChange={(e) => setModelName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void handleSaveModel(); if (e.key === 'Escape') setNamingModel(false) }} />
              <Button onClick={() => handleSaveModel()}>{t('report.cfgModelSave')}</Button>
              <Button variant="secondary" onClick={() => setNamingModel(false)}>{t('actions.cancel')}</Button>
            </div>
          )}
          {modelMsg && <p className="text-[12px] mt-2" style={{ color: modelMsg.error ? 'var(--color-danger-text)' : 'var(--text-tertiary)' }}>{modelMsg.text}</p>}
        </div>

        {/* Comentário do período */}
        <div>
          <p className={heading}>{t('report.cfgComment')}</p>
          <Textarea rows={4} value={config.comment} placeholder={t('report.cfgCommentPh')} onChange={(e) => patch({ comment: e.target.value })} />
        </div>

        <div className="grid grid-cols-2 gap-5">
          <div>
            <p className={heading}>{t('report.layout')}</p>
            <div className="flex gap-4">
              {(['standard', 'ploomes'] as const).map((layout) => (
                <label key={layout} className="flex items-center gap-2 cursor-pointer group">
                  <input type="radio" name="layout" value={layout} checked={config.layout === layout} onChange={() => changeLayout(layout)}
                    className="w-3.5 h-3.5 accent-[var(--text-primary)]" />
                  <span className={labelCls}>{t(`report.layout_${layout}`)}</span>
                </label>
              ))}
            </div>
          </div>
          <div>
            <p className={heading}>{t('report.cfgLang')}</p>
            <Select value={config.lang ?? ''} onChange={(e) => patch({ lang: (e.target.value || undefined) as ReportConfig['lang'] })}>
              <option value="">{t('report.cfgLangProject')} ({project.language.toUpperCase()})</option>
              <option value="pt">Português</option>
              <option value="en">English</option>
              <option value="es">Español</option>
            </Select>
          </div>
        </div>

        <div>
          <p className={heading}>{t('report.headerWidgets')}</p>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
            {headerWidgets.map(({ key, label }) => (
              <label key={key} className="flex items-center gap-2.5 cursor-pointer group">
                <input type="checkbox" checked={config.header[key]} onChange={() => toggleHeader(key)} className={checkCls} />
                <span className={labelCls}>{label}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Frentes */}
        {phases.length > 1 && (
          <div>
            <p className={heading}>{t('report.cfgFronts')}</p>
            <div className="space-y-1.5">
              <label className="flex items-center gap-2.5 cursor-pointer group">
                <input type="checkbox" checked={config.phaseIds === null} onChange={() => patch({ phaseIds: config.phaseIds === null ? [] : null })} className={checkCls} />
                <span className={labelCls}>{t('report.cfgFrontsAll')}</span>
              </label>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 pl-6">
                {phases.map((ph) => (
                  <label key={ph.id} className="flex items-center gap-2.5 cursor-pointer group min-w-0">
                    <input type="checkbox" checked={selectedFronts.has(ph.id)} onChange={() => toggleFront(ph.id)} className={checkCls} />
                    <span className={`${labelCls} truncate`}>{ph.name}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Seções e ordem */}
        <div>
          <p className={heading}>{t('report.cfgOrder')}</p>
          <div className="space-y-1">
            {config.order.map((key) => {
              if (key.startsWith('block:')) {
                const block = config.blocks.find((b) => `block:${b.id}` === key)
                if (!block) return null
                return (
                  <div key={key} className="rounded-[var(--radius-lg)] p-3 space-y-2" style={{ background: 'var(--surface-subtle)' }}>
                    <div className="flex items-center gap-2">
                      <span className="text-[12px] text-[var(--text-tertiary)] shrink-0">{t('report.cfgBlockLabel')}</span>
                      <Input value={block.title} maxLength={120} placeholder={t('report.cfgBlockTitle')} onChange={(e) => updateBlock(block.id, { title: e.target.value })} />
                      {arrows(key)}
                      <button type="button" className="text-[12px] underline text-[var(--text-tertiary)] shrink-0" onClick={() => removeBlock(block.id)}>{t('report.cfgBlockRemove')}</button>
                    </div>
                    <Textarea rows={3} value={block.text} placeholder={t('report.cfgBlockText')} onChange={(e) => updateBlock(block.id, { text: e.target.value })} />
                  </div>
                )
              }
              const sk = key as SectionKey
              return (
                <div key={key}>
                  <div className="flex items-center justify-between gap-2 py-0.5">
                    <label className="flex items-center gap-2.5 cursor-pointer group min-w-0">
                      <input type="checkbox" checked={config.sections[sk]} onChange={() => toggleSection(sk)} className={checkCls} />
                      <span className={`${labelCls} truncate`}>{t(SECTION_LABEL_KEY[sk])}</span>
                    </label>
                    {arrows(key)}
                  </div>
                  {sk === 'openPoints' && config.sections.openPoints && (
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pl-6 pb-1.5">
                      <label className="flex items-center gap-2 cursor-pointer group">
                        <input type="checkbox" checked={config.openPoints.includeResolved} className={checkCls}
                          onChange={() => patch({ openPoints: { ...config.openPoints, includeResolved: !config.openPoints.includeResolved } })} />
                        <span className={labelCls}>{t('report.cfgOpIncludeResolved')}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer group">
                        <input type="checkbox" checked={config.openPoints.includeDescription} className={checkCls}
                          onChange={() => patch({ openPoints: { ...config.openPoints, includeDescription: !config.openPoints.includeDescription } })} />
                        <span className={labelCls}>{t('report.cfgOpIncludeDescription')}</span>
                      </label>
                      <Select wrapperClassName="min-w-[170px]" aria-label={t('report.cfgOpGroupBy')} value={config.openPoints.groupBy}
                        onChange={(e) => patch({ openPoints: { ...config.openPoints, groupBy: e.target.value as 'none' | 'priority' } })}>
                        <option value="none">{t('report.cfgGroupNone')}</option>
                        <option value="priority">{t('report.cfgGroupPriority')}</option>
                      </Select>
                    </div>
                  )}
                  {sk === 'notes' && config.sections.notes && (
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pl-6 pb-1.5">
                      <Select wrapperClassName="min-w-[170px]" aria-label={t('report.cfgNotesPeriod')} value={String(config.notes.periodDays)}
                        onChange={(e) => patch({ notes: { ...config.notes, periodDays: Number(e.target.value) } })}>
                        <option value="7">{t('report.cfgPeriod7')}</option>
                        <option value="15">{t('report.cfgPeriod15')}</option>
                        <option value="30">{t('report.cfgPeriod30')}</option>
                        <option value="0">{t('report.cfgPeriodAll')}</option>
                      </Select>
                      <label className="flex items-center gap-2 cursor-pointer group">
                        <input type="checkbox" checked={config.notes.includeMeetings} className={checkCls}
                          onChange={() => patch({ notes: { ...config.notes, includeMeetings: !config.notes.includeMeetings } })} />
                        <span className={labelCls}>{t('report.cfgNotesMeetings')}</span>
                      </label>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          <button type="button" className="mt-2 text-[13px] underline text-[var(--text-secondary)]" onClick={addBlock}>+ {t('report.cfgAddBlock')}</button>
          {exposesOperation && (
            <p className="text-[12px] mt-3 p-2.5 rounded-[var(--radius-md)]" style={{ background: 'var(--color-warning-bg)', color: 'var(--color-warning-text)' }}>
              {t('report.cfgPublicWarn')}
            </p>
          )}
        </div>

        {config.sections.plan && (
          <div>
            <p className={heading}>{t('report.planColumns')}</p>
            <div className="space-y-1.5">
              <label className="flex items-center gap-2.5 cursor-not-allowed opacity-60">
                <input type="checkbox" checked disabled className="w-3.5 h-3.5 rounded" />
                <span className="text-[13px] text-[var(--text-secondary)]">{t('report.name')}</span>
              </label>
              {planColumns.map(({ key, label }) => (
                <label key={key} className="flex items-center gap-2.5 cursor-pointer group">
                  <input type="checkbox" checked={config.planColumns[key]} onChange={() => toggleColumn(key)} className={checkCls} />
                  <span className={labelCls}>{label}</span>
                </label>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
