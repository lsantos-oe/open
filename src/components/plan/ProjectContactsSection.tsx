import { useMemo, useState } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { Project, ProjectContact } from '@/types'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Input'
import { contactsForClients } from '@/utils/contacts'

/** Sponsors e champions do cliente no projeto (avaliadores do ciclo), com "recebe pesquisa de CSAT". */
export default function ProjectContactsSection({ project }: { project: Project }) {
  const { contacts, projectContacts, setProjectContact, removeProjectContact } = useAppStore()
  const [pick, setPick] = useState('')
  const [pickRole, setPickRole] = useState<ProjectContact['role']>('champion')

  const mine = useMemo(() => projectContacts.filter((c) => c.projectId === project.id), [projectContacts, project.id])
  const available = useMemo(
    () => contactsForClients(contacts, project.clientIds).filter((k) => !mine.some((m) => m.contactId === k.id)),
    [contacts, project.clientIds, mine],
  )

  return (
    <section aria-label="Avaliadores do cliente">
      <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>Avaliadores do cliente</h2>
      <p className="text-xs mb-3" style={{ color: 'var(--text-tertiary)' }}>
        Patrocinador e champions que aprovam o escopo e avaliam o ciclo. Marque quem recebe a pesquisa de satisfação.
      </p>
      {mine.length > 0 && (
        <div className="divide-y mb-3 rounded-[var(--radius-lg)] border" style={{ borderColor: 'var(--border-default)' }}>
          {mine.map((m) => {
            const k = contacts.find((c) => c.id === m.contactId)
            return (
              <div key={m.contactId} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="flex-1 truncate" style={{ color: 'var(--text-primary)' }}>
                  {k?.name ?? 'Contato removido'}{k?.role && <span className="text-xs ml-1.5" style={{ color: 'var(--text-tertiary)' }}>{k.role}</span>}
                </span>
                <Select value={m.role} onChange={(e) => setProjectContact({ ...m, role: e.target.value as ProjectContact['role'] })} style={{ width: 150 }}>
                  <option value="sponsor">Patrocinador</option>
                  <option value="champion">Champion</option>
                </Select>
                <label className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  <input type="checkbox" checked={m.receivesSurvey} onChange={(e) => setProjectContact({ ...m, receivesSurvey: e.target.checked })} />
                  Recebe pesquisa CSAT
                </label>
                <button className="text-xs" style={{ color: 'var(--text-tertiary)' }} onClick={() => removeProjectContact(project.id, m.contactId)} title="Remover">×</button>
              </div>
            )
          })}
        </div>
      )}
      <div className="flex gap-2 items-center">
        <Select value={pick} onChange={(e) => setPick(e.target.value)} style={{ maxWidth: 280 }}>
          <option value="">{available.length ? 'Escolher contato do cliente...' : 'Nenhum outro contato do cliente'}</option>
          {available.map((k) => <option key={k.id} value={k.id}>{k.name}{k.role ? ` (${k.role})` : ''}</option>)}
        </Select>
        <Select value={pickRole} onChange={(e) => setPickRole(e.target.value as ProjectContact['role'])} style={{ width: 150 }}>
          <option value="sponsor">Patrocinador</option>
          <option value="champion">Champion</option>
        </Select>
        <Button size="sm" disabled={!pick} onClick={() => { setProjectContact({ projectId: project.id, contactId: pick, role: pickRole, receivesSurvey: true }); setPick('') }}>Adicionar</Button>
      </div>
    </section>
  )
}
