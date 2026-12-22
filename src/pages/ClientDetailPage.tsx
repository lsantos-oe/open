import DocumentationPanel from '@/components/docs/DocumentationPanel'
import { TrashButton } from '@/components/ui/TrashButton'
import { useRouteEntityId } from '@/hooks/useRouteEntityId'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/Badge'
import { useState, useMemo, ReactNode } from 'react'
import { useParams, useNavigate, Link, useSearchParams } from 'react-router-dom'
import { useAppStore } from '@/store/useAppStore'
import { ClientContact, ClientCsAssignment, ClientStatus, EntryOwner, TeamMember } from '@/types'
import { Button } from '@/components/ui/Button'
import { Input, Field, Select } from '@/components/ui/Input'
import { DateField } from '@/components/ui/DatePicker'
import { Modal } from '@/components/ui/Modal'
import CountrySelect from '@/components/ui/CountrySelect'
import OwnersField from '@/components/plan/OwnersField'
import PlaybookAccountSection from '@/components/clients/PlaybookAccountSection'
import { AnchorNav } from '@/components/ui/AnchorNav'
import {
  RocketIcon, RefreshIcon, PinIcon, WarningIcon, ClockIcon,
  PersonIcon, CalendarIcon, CheckCircleIcon, NoteIcon,
} from '@/components/ui/icons'
import { contactsForClient } from '@/utils/contacts'
import { EntityCodeLink } from '@/components/ui/CodeBadge'
import { AddToGroupModal } from '@/components/clients/GroupModals'
import { groupsOfClient } from '@/utils/clientGroups'
import DocField from '@/components/editor/DocField'
import { findCountry } from '@/data/countries'
import { formatDistanceToNow } from 'date-fns'
import { ptBR } from 'date-fns/locale'

const STATUS_LABEL: Record<ClientStatus, string> = {
  pre_venda: 'Pré-venda',
  implantacao: 'Implantação',
  sustentacao_novos_projetos: 'Sustentação / Novos projetos',
}

const STATUSES: ClientStatus[] = ['pre_venda', 'implantacao', 'sustentacao_novos_projetos']

type Tab = 'overview' | 'contacts' | 'docs' | 'csHistory' | 'timeline'

const EVENT_ICONS: Record<string, ReactNode> = {
  project_created: <RocketIcon className="w-4 h-4" />,
  status_changed: <RefreshIcon className="w-4 h-4" />,
  baseline_set: <PinIcon className="w-4 h-4" />,
  risk_added: <WarningIcon className="w-4 h-4" />,
  delay_logged: <ClockIcon className="w-4 h-4" />,
  member_added: <PersonIcon className="w-4 h-4" />,
  meeting_held: <CalendarIcon className="w-4 h-4" />,
  open_point_resolved: <CheckCircleIcon className="w-4 h-4" />,
  note: <NoteIcon className="w-4 h-4" />,
}

export default function ClientDetailPage() {
  const { t } = useTranslation()
  const { id, pending } = useRouteEntityId('clients')
  const navigate = useNavigate()
  const { clients, projects, teamDirectory, contacts, updateClient, deleteClient, createContact, updateContact, linkContactToClient, unlinkContactFromClient, addCsAssignment, removeCsAssignment } = useAppStore()
  const [searchParams] = useSearchParams()
  const [tab, setTab] = useState<Tab>(() => {
    const q = searchParams.get('tab')
    return (['overview', 'contacts', 'docs', 'csHistory', 'timeline'] as const).find((t) => t === q) ?? 'overview'
  })
  const clientGroups = useAppStore((s) => s.clientGroups)
  const [addToGroup, setAddToGroup] = useState(false)
  const allowMultipleGroups = useAppStore((s) => s.settings.allowMultipleClientGroups ?? false)

  const client = clients.find((c) => c.id === id)

  // ── Nome do cliente (clique no título para editar) ──
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState('')
  const nameTaken = nameDraft.trim() !== '' && clients.some((c) => c.id !== client?.id && !c.archived && c.name.trim().toLowerCase() === nameDraft.trim().toLowerCase())
  function saveName() {
    const next = nameDraft.trim()
    if (client && next && next !== client.name && !nameTaken) updateClient(client.id, { name: next })
    setEditingName(false)
  }

  // ── Overview local state ──
  const [editingLink, setEditingLink] = useState(false)
  const [linkDraft, setLinkDraft] = useState(client?.ploomesLink ?? '')
  const [showArchiveConfirm, setShowArchiveConfirm] = useState(false)

  // ── Contact modal state ──
  const [showContactModal, setShowContactModal] = useState(false)
  const [editContact, setEditContact] = useState<ClientContact | null>(null)
  const [contactMode, setContactMode] = useState<'new' | 'existing'>('new')
  const [existingContactId, setExistingContactId] = useState('')
  const [contactForm, setContactForm] = useState({ name: '', role: '', email: '', phone: '' })

  // ── CS assignment modal state ──
  const [showCsModal, setShowCsModal] = useState(false)
  const [csMode, setCsMode] = useState<'directory' | 'text'>('directory')
  const [csUserId, setCsUserId] = useState('')
  const [csName, setCsName] = useState('')
  const [csDate, setCsDate] = useState(new Date().toISOString().slice(0, 10))
  const [csNote, setCsNote] = useState('')

  const directoryAsTeam: TeamMember[] = useMemo(
    () => teamDirectory.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name ?? p.email ?? '', role: '', email: p.email ?? undefined, userId: p.id })),
    [teamDirectory],
  )

  if (!client && pending) return null
  if (!client) {
    return (
      <div className="p-6">
        <p className="text-sm" style={{ color: 'var(--text-tertiary)' }}>Cliente não encontrado.</p>
        <Link to="/wallet" className="text-sm" style={{ color: 'var(--text-secondary)' }}>← Voltar pra Carteira</Link>
      </div>
    )
  }

  const clientContacts = contactsForClient(contacts, client.id)
  const otherContacts = contacts.filter((c) => !c.clientIds.includes(client.id))
  const clientProjects = projects.filter((p) => p.clientIds.includes(client.id))
  const sortedCsHistory = [...client.csHistory].sort((a, b) => b.assignedAt.localeCompare(a.assignedAt))
  const currentCs = sortedCsHistory[0]

  const timelineEvents = clientProjects
    .flatMap((p) => (p.history ?? []).map((h) => ({ ...h, projectName: p.name, projectId: p.id })))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  function saveLink() {
    updateClient(client!.id, { ploomesLink: linkDraft || undefined })
    setEditingLink(false)
  }

  function openAddContact() {
    setEditContact(null)
    setContactMode('new')
    setExistingContactId('')
    setContactForm({ name: '', role: '', email: '', phone: '' })
    setShowContactModal(true)
  }

  function openEditContact(c: ClientContact) {
    setEditContact(c)
    setContactMode('new')
    setContactForm({ name: c.name, role: c.role ?? '', email: c.email ?? '', phone: c.phone ?? '' })
    setShowContactModal(true)
  }

  function saveContact() {
    if (editContact) {
      if (!contactForm.name.trim()) return
      updateContact(editContact.id, {
        name: contactForm.name.trim(),
        role: contactForm.role || undefined,
        email: contactForm.email || undefined,
        phone: contactForm.phone || undefined,
      })
    } else if (contactMode === 'existing') {
      if (!existingContactId) return
      linkContactToClient(existingContactId, client!.id)
    } else {
      if (!contactForm.name.trim()) return
      createContact({
        name: contactForm.name.trim(),
        role: contactForm.role || undefined,
        email: contactForm.email || undefined,
        phone: contactForm.phone || undefined,
        clientIds: [client!.id],
      })
    }
    setShowContactModal(false)
  }

  function openAddCs() {
    setCsMode('directory'); setCsUserId(''); setCsName(''); setCsDate(new Date().toISOString().slice(0, 10)); setCsNote('')
    setShowCsModal(true)
  }

  function saveCs() {
    let owner: EntryOwner
    if (csMode === 'directory') {
      const profile = teamDirectory.filter((p) => p.active).find((p) => p.id === csUserId)
      if (!profile) return
      owner = { id: crypto.randomUUID(), type: 'member', memberId: profile.id, name: profile.name ?? profile.email ?? '' }
    } else {
      if (!csName.trim()) return
      owner = { id: crypto.randomUUID(), type: 'text', name: csName.trim() }
    }
    addCsAssignment(client!.id, { owner, assignedAt: csDate, note: csNote || undefined })
    setShowCsModal(false)
  }

  const TABS: { id: Tab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'contacts', label: `Contatos${clientContacts.length ? ` (${clientContacts.length})` : ''}` },
    { id: 'docs', label: 'Documentação' },
    { id: 'csHistory', label: 'Histórico de CS' },
    { id: 'timeline', label: 'Timeline' },
  ]

  return (
    <div>
      {/* Topbar */}
      <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-1">
        <div className="flex items-center gap-3 min-w-0">
          {editingName ? (
            <div className="min-w-0">
              <input
                autoFocus
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={saveName}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                  if (e.key === 'Escape') { setNameDraft(client.name); setEditingName(false) }
                }}
                aria-label="Nome do cliente"
                className="text-xl font-semibold bg-transparent outline-none border-b"
                style={{ color: 'var(--text-primary)', borderColor: nameTaken ? 'var(--color-danger-text)' : 'var(--text-tertiary)', width: `${Math.min(60, Math.max(10, nameDraft.length + 2))}ch` }}
              />
              {nameTaken && <p className="text-xs mt-1" role="alert" style={{ color: 'var(--color-danger-text)' }}>Já existe um cliente com esse nome.</p>}
            </div>
          ) : (
            <h1
              onClick={() => { setNameDraft(client.name); setEditingName(true) }}
              className="text-xl font-semibold truncate cursor-text hover:opacity-70 transition-opacity"
              style={{ color: 'var(--text-primary)' }}
              title="Clique para editar o nome do cliente"
            >
              {client.name}
            </h1>
          )}
          <EntityCodeLink table="clients" id={client.id} />
          {groupsOfClient(clientGroups, client.id).map((g) => (
            <Link key={g.id} to={`/wallet/groups/${g.id}`} className="shrink-0 hover:opacity-80" title="Abrir o grupo">
              <Badge variant="primary" size="sm">Grupo · {g.name}</Badge>
            </Link>
          ))}
          {clientGroups.length > 0 && (allowMultipleGroups || groupsOfClient(clientGroups, client.id).length === 0) && (
            <button className="text-xs shrink-0" style={{ color: 'var(--text-tertiary)' }} onClick={() => setAddToGroup(true)}>{t('addBtn.group')}</button>
          )}
        </div>
        <TrashButton label="Excluir cliente" onClick={() => setShowArchiveConfirm(true)} />
      </div>

      <div className="px-6 pt-3">
        <AnchorNav items={TABS} onNavigate={(id) => setTab(id as Tab)} active={tab} />
      </div>

      <div className="p-6">
        {tab === 'overview' && (<div className="max-w-5xl">
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4">
              <Field label="País">
                <CountrySelect value={client.country} onChange={(code) => updateClient(client.id, { country: code })} />
              </Field>
              <Field label="Status">
                <Select value={client.status} onChange={(e) => updateClient(client.id, { status: e.target.value as ClientStatus })}>
                  {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                </Select>
              </Field>
            </div>

            <Field label="Owner">
              <OwnersField owners={client.owners} onChange={(owners) => updateClient(client.id, { owners })} teamMembers={directoryAsTeam} />
            </Field>

            <PlaybookAccountSection client={client} />

            <Field label="Link no Ploomes">
              {editingLink ? (
                <div className="flex gap-2">
                  <Input autoFocus value={linkDraft} onChange={(e) => setLinkDraft(e.target.value)} placeholder="https://..." />
                  <Button size="sm" onClick={saveLink}>Salvar</Button>
                  <Button size="sm" variant="secondary" onClick={() => setEditingLink(false)}>Cancelar</Button>
                </div>
              ) : client.ploomesLink ? (
                <div className="flex items-center gap-2">
                  <a href={client.ploomesLink} target="_blank" rel="noopener noreferrer">
                    <Button size="sm" variant="secondary">Abrir no Ploomes ↗</Button>
                  </a>
                  <button onClick={() => { setLinkDraft(client.ploomesLink ?? ''); setEditingLink(true) }} className="text-xs" style={{ color: 'var(--text-tertiary)' }}>editar</button>
                </div>
              ) : (
                <button onClick={() => { setLinkDraft(''); setEditingLink(true) }} className="text-sm" style={{ color: 'var(--text-secondary)' }}>+ Adicionar link</button>
              )}
            </Field>

            <Field label="Notas">
              <DocField kind="client.notes" target={{ id: client.id }} value={client.notes} minHeight={110} />
            </Field>

            <Field label="Projetos vinculados">
              {clientProjects.length === 0 ? (
                <p className="text-sm" style={{ color: 'var(--text-tertiary)' }}>Nenhum projeto vinculado a este cliente ainda.</p>
              ) : (
                <div className="space-y-1">
                  {clientProjects.map((p) => (
                    <Link key={p.id} to={`/projects/${p.id}`} className="block text-sm py-1" style={{ color: 'var(--text-secondary)' }}>
                      {p.name}
                    </Link>
                  ))}
                </div>
              )}
            </Field>
          </div>
        </div>)}

        {tab === 'contacts' && (<div className="max-w-5xl">
          <div>
            <div className="flex items-center justify-between mb-3">
              <Link to="/contacts" className="text-xs" style={{ color: 'var(--text-secondary)' }}>Ver todos os contatos →</Link>
              <Button size="sm" onClick={openAddContact}>{t('addBtn.contact')}</Button>
            </div>
            {clientContacts.length === 0 ? (
              <p className="text-sm text-center py-10" style={{ color: 'var(--text-tertiary)' }}>Nenhum contato vinculado ainda.</p>
            ) : (
              <div className="overflow-hidden" style={{ borderColor: 'var(--border-default)' }}>
                <table className="w-full text-sm">
                  <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
                    {clientContacts.map((c) => (
                      <tr key={c.id} className="group">
                        <td className="px-4 py-2.5">
                          <p className="font-medium" style={{ color: 'var(--text-primary)' }}>{c.name} {c.role && <span className="font-normal text-xs" style={{ color: 'var(--text-tertiary)' }}>· {c.role}</span>}</p>
                          {(c.email || c.phone) && (
                            <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{[c.email, c.phone].filter(Boolean).join(' · ')}</p>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          {c.clientIds.length > 1 && (
                            <Badge size="sm" className="mr-2">{c.clientIds.length} clientes</Badge>
                          )}
                          <span className="opacity-0 group-hover:opacity-100 transition-opacity">
                            <button onClick={() => openEditContact(c)} className="text-xs mr-2" style={{ color: 'var(--text-tertiary)' }}>editar</button>
                            <button onClick={() => unlinkContactFromClient(c.id, client.id)} className="text-xs" style={{ color: 'var(--color-danger-text)' }}>desvincular</button>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>)}

        {tab === 'docs' && (<div className="max-w-5xl">
          <DocumentationPanel scope={{ kind: 'client', id: client.id }} />
        </div>)}

        {tab === 'csHistory' && (<div className="max-w-5xl">
          <div>
            <div className="flex justify-end mb-3">
              <Button size="sm" onClick={openAddCs}>+ Atribuir CS</Button>
            </div>
            {sortedCsHistory.length === 0 ? (
              <p className="text-sm text-center py-10" style={{ color: 'var(--text-tertiary)' }}>Nenhum CS atribuído ainda.</p>
            ) : (
              <div className="space-y-2">
                {sortedCsHistory.map((a, i) => (
                  <div key={a.id} className="flex items-center gap-3 p-3 rounded-[var(--radius-lg)] border group" style={{ background: i === 0 ? 'var(--oe-primary-light)' : 'var(--surface-subtle)', borderColor: i === 0 ? 'var(--oe-primary-mid)' : 'var(--border-default)' }}>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                        {a.owner.name} {i === 0 && <span className="text-xs font-normal" style={{ color: 'var(--text-secondary)' }}>· atual</span>}
                      </p>
                      <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>desde {a.assignedAt}{a.note ? ` · ${a.note}` : ''}</p>
                    </div>
                    <button onClick={() => removeCsAssignment(client.id, a.id)} className="text-xs opacity-0 group-hover:opacity-100 transition-opacity" style={{ color: 'var(--color-danger-text)' }}>remover</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>)}

        {tab === 'timeline' && (<div className="max-w-5xl">
          <div>
            {timelineEvents.length === 0 ? (
              <p className="text-sm text-center py-10" style={{ color: 'var(--text-tertiary)' }}>Nenhum evento ainda — a timeline agrega o histórico dos projetos vinculados.</p>
            ) : (
              <div className="relative pl-10">
                <div className="absolute left-4 top-0 bottom-0 w-px" style={{ background: 'var(--border-default)' }} />
                <div className="space-y-3">
                  {timelineEvents.map((e) => (
                    <div key={e.id} className="relative">
                      <div className="absolute -left-10 w-8 h-8 rounded-[var(--radius-pill)] flex items-center justify-center text-base" style={{ background: 'var(--surface-card)', border: '2px solid var(--border-default)' }}>
                        {EVENT_ICONS[e.event] ?? '•'}
                      </div>
                      <div className="p-3 rounded-[var(--radius-lg)]" style={{ background: 'var(--surface-card)', border: '1px solid var(--border-default)' }}>
                        <div className="flex items-baseline gap-2 flex-wrap">
                          <Link to={`/projects/${e.projectId}`} className="text-xs font-medium px-1.5 py-0.5 rounded" style={{ background: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}>
                            {e.projectName}
                          </Link>
                          <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{e.title}</span>
                          <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                            {formatDistanceToNow(new Date(e.createdAt), { addSuffix: true, locale: ptBR })}
                          </span>
                        </div>
                        {e.detail && <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>{e.detail}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>)}
      </div>

      {/* Add/Edit Contact Modal */}
      <Modal
        open={showContactModal}
        title={editContact ? 'Editar contato' : 'Novo contato'}
        onClose={() => setShowContactModal(false)}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowContactModal(false)}>Cancelar</Button>
            <Button
              onClick={saveContact}
              disabled={contactMode === 'existing' && !editContact ? !existingContactId : !contactForm.name.trim()}
            >
              Salvar
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {!editContact && (
            <div className="flex gap-1 p-1 rounded-[var(--radius-md)] mb-1" style={{ background: 'var(--surface-subtle)' }}>
              <button
                type="button"
                onClick={() => setContactMode('new')}
                className="flex-1 text-xs font-medium py-1.5 rounded-[var(--radius-sm)] transition-colors"
                style={contactMode === 'new' ? { background: 'var(--surface-page)', color: 'var(--text-primary)' } : { color: 'var(--text-tertiary)' }}
              >
                Novo contato
              </button>
              <button
                type="button"
                onClick={() => setContactMode('existing')}
                className="flex-1 text-xs font-medium py-1.5 rounded-[var(--radius-sm)] transition-colors"
                style={contactMode === 'existing' ? { background: 'var(--surface-page)', color: 'var(--text-primary)' } : { color: 'var(--text-tertiary)' }}
              >
                Vincular existente
              </button>
            </div>
          )}
          {!editContact && contactMode === 'existing' ? (
            <Field label="Contato">
              <Select value={existingContactId} onChange={(e) => setExistingContactId(e.target.value)}>
                <option value="">Selecione...</option>
                {otherContacts.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}{c.role ? ` · ${c.role}` : ''}</option>
                ))}
              </Select>
            </Field>
          ) : (
            <>
              <Field label="Nome" required>
                <Input autoFocus value={contactForm.name} onChange={(e) => setContactForm((f) => ({ ...f, name: e.target.value }))} />
              </Field>
              <Field label="Cargo">
                <Input value={contactForm.role ?? ''} onChange={(e) => setContactForm((f) => ({ ...f, role: e.target.value }))} />
              </Field>
              <Field label="E-mail">
                <Input type="email" value={contactForm.email ?? ''} onChange={(e) => setContactForm((f) => ({ ...f, email: e.target.value }))} />
              </Field>
              <Field label="Telefone">
                <Input value={contactForm.phone ?? ''} onChange={(e) => setContactForm((f) => ({ ...f, phone: e.target.value }))} />
              </Field>
            </>
          )}
        </div>
      </Modal>

      {/* Add CS assignment modal */}
      <Modal
        open={showCsModal}
        title="Atribuir CS"
        onClose={() => setShowCsModal(false)}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowCsModal(false)}>Cancelar</Button>
            <Button onClick={saveCs}>Adicionar</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Responsável de CS" required>
            <OwnersField
              owners={csMode === 'directory'
                ? (csUserId ? [{ id: `cs:${csUserId}`, type: 'member' as const, memberId: csUserId, name: teamDirectory.find((p) => p.id === csUserId)?.name ?? '' }] : [])
                : (csName.trim() ? [{ id: 'cs:text', type: 'text' as const, name: csName.trim() }] : [])}
              onChange={(next) => {
                const o = next[next.length - 1]
                if (!o) { setCsUserId(''); setCsName(''); return }
                if (o.type === 'member') { setCsMode('directory'); setCsUserId(o.memberId ?? ''); setCsName('') }
                else { setCsMode('text'); setCsName(o.name); setCsUserId('') }
              }}
              teamMembers={directoryAsTeam}
              max={1}
            />
          </Field>
          <Field label="Desde" required>
            <DateField value={csDate} onChange={setCsDate} />
          </Field>
          <Field label="Nota">
            <Input value={csNote} onChange={(e) => setCsNote(e.target.value)} placeholder="Opcional" />
          </Field>
        </div>
      </Modal>

      {/* Delete confirm */}
      <Modal
        open={showArchiveConfirm}
        title="Excluir cliente"
        onClose={() => setShowArchiveConfirm(false)}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowArchiveConfirm(false)}>Cancelar</Button>
            <Button
              variant="danger"
              onClick={() => { deleteClient(client.id); navigate('/wallet') }}
              disabled={clientProjects.length > 0}
            >
              Excluir
            </Button>
          </>
        }
      >
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          {clientProjects.length > 0
            ? `Este cliente tem ${clientProjects.length} projeto(s) vinculado(s) — não é possível excluir enquanto houver projetos ligados a ele.`
            : `Excluir "${client.name}"? Esta ação não pode ser desfeita.`}
        </p>
      </Modal>

      <AddToGroupModal open={addToGroup} onClose={() => setAddToGroup(false)} clientIds={[client.id]} />
    </div>
  )
}
