import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/store/useAppStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Modal } from '@/components/ui/Modal'
import { Input, Select, Field } from '@/components/ui/Input'
import { StatusDot } from '@/components/ui/StatusDot'
import { AvatarStack } from '@/components/ui/AvatarStack'
import { SearchInput } from '@/components/ui/SearchInput'
import { FilterMenu } from '@/components/ui/FilterMenu'
import { ColumnsMenu } from '@/components/ui/ColumnsMenu'
import { SortableHeader } from '@/components/ui/SortableHeader'
import { MultiSelect } from '@/components/ui/MultiSelect'
import { ViewToggle } from '@/components/ui/ViewToggle'
import { OrgChart } from '@/components/people/OrgChart'
import { PloomesSyncButton } from '@/components/timeoff/PloomesSyncButton'
import { PersonModal } from '@/components/people/PersonModal'
import { EmptyState } from '@/components/ui/EmptyState'
import { UsersGroupIcon } from '@/components/ui/icons'
import { useSort } from '@/hooks/useSort'
import { useColumnVisibility, ColumnDef } from '@/hooks/useColumnVisibility'
import type { UserRole, DbProfile } from '@/types/database'
import { USER_FUNCTIONS, labelOf } from '@/utils/playbook'
import { personName, squadsOf } from '@/utils/orgTree'

const COLUMNS: ColumnDef[] = [
  { key: 'name', label: 'Nome', locked: true },
  { key: 'job', label: 'Cargo' },
  { key: 'squads', label: 'Squads' },
  { key: 'leader', label: 'Líder' },
  { key: 'functions', label: 'Função' },
  { key: 'role', label: 'Papel' },
  { key: 'status', label: 'Status' },
]

const SORTABLE = ['name', 'job', 'leader', 'role', 'status']
const COLUMN_HINTS: Record<string, string> = {
  leader: 'Define o organograma e aprova férias, folgas e créditos desta pessoa',
  functions: 'Função de trabalho no playbook de OE (não muda o acesso)',
  role: 'Acesso no Open',
}
const DASH = <span style={{ color: 'var(--text-disabled)' }}>—</span>

/** Pessoas: a lista (só administradores) e o organograma da área (todos veem). Usado na aba "Pessoas" das Configurações
 *  e na rota /users. */
export function PeoplePanel() {
  const isAdmin = useAuthStore((s) => s.profile?.role === 'admin')
  const [view, setView] = useState<'list' | 'org'>('list')
  const [editing, setEditing] = useState<string | null>(null)
  if (!isAdmin) return <OrgChart />
  return (
    <div>
      <div className="flex mb-4">
        <ViewToggle value={view} onChange={setView} options={[{ value: 'list', label: 'Lista' }, { value: 'org', label: 'Organograma' }]} />
      </div>
      {view === 'list' ? <UsersManagementPanel /> : <OrgChart onSelect={setEditing} />}
      <PersonModal personId={editing} onClose={() => setEditing(null)} />
    </div>
  )
}

/** Lista de usuários: a linha abre a edição da pessoa; também convida e mostra os convites pendentes. */
function UsersManagementPanel() {
  const { t } = useTranslation()
  const { teamDirectory, invitedUsers, inviteUser, deleteInvite, squads, squadMembers } = useAppStore()
  const { user } = useAuthStore()

  const [editing, setEditing] = useState<string | null>(null)
  const [showInvite, setShowInvite] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteName, setInviteName] = useState('')
  const [inviteRole, setInviteRole] = useState<UserRole>('member')

  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState<UserRole[]>([])
  const [squadFilter, setSquadFilter] = useState<string[]>([])
  const [statusFilter, setStatusFilter] = useState<('active' | 'revoked')[]>([])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return teamDirectory.filter((p) => {
      if (roleFilter.length > 0 && !roleFilter.includes(p.role)) return false
      if (statusFilter.length > 0) {
        const status = p.active ? 'active' : 'revoked'
        if (!statusFilter.includes(status)) return false
      }
      if (squadFilter.length > 0 && !squadMembers.some((m) => m.user_id === p.id && squadFilter.includes(m.squad_id))) return false
      if (!q) return true
      return (p.name ?? '').toLowerCase().includes(q) || (p.email ?? '').toLowerCase().includes(q) || (p.job_title ?? '').toLowerCase().includes(q)
    })
  }, [teamDirectory, squadMembers, query, roleFilter, statusFilter, squadFilter])

  const leaderName = (p: DbProfile) => {
    const leader = teamDirectory.find((l) => l.id === p.leader_id)
    return leader ? personName(leader) : ''
  }

  const { sortField, sortDir, toggleSort, sortItems } = useSort<DbProfile>({
    name: (p) => p.name ?? p.email ?? '',
    job: (p) => p.job_title ?? '',
    leader: (p) => leaderName(p),
    role: (p) => p.role,
    status: (p) => (p.active ? 0 : 1),
  }, 'name')
  const { isVisible, toggle: toggleColumn } = useColumnVisibility('users.columns', COLUMNS)
  const filteredUsers = sortItems(filtered)

  function openInvite() {
    setInviteEmail(''); setInviteName(''); setInviteRole('member')
    setShowInvite(true)
  }

  function handleInvite() {
    if (!inviteEmail.trim()) return
    inviteUser({ email: inviteEmail.trim(), name: inviteName.trim() || undefined, role: inviteRole })
    setShowInvite(false)
  }

  return (
    <div>

      <div className="flex items-center gap-2 mb-4 flex-wrap">
        <SearchInput
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar por nome, e-mail ou cargo..."
        />
        <div className="flex-1" />
        <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{teamDirectory.filter((p) => p.active).length} com acesso{invitedUsers.length > 0 ? ` · ${invitedUsers.length} ${invitedUsers.length === 1 ? 'convite pendente' : 'convites pendentes'}` : ''}</span>
        <ColumnsMenu columns={COLUMNS} isVisible={isVisible} onToggle={toggleColumn} />
        <FilterMenu
          activeCount={roleFilter.length + statusFilter.length + squadFilter.length}
          onClear={() => { setRoleFilter([]); setStatusFilter([]); setSquadFilter([]) }}
        >
          <Field label="Squad">
            <MultiSelect values={squadFilter} onChange={setSquadFilter} placeholder="Todos os squads" options={squads.map((q) => ({ id: q.id, label: q.name }))} />
          </Field>
          <Field label="Papel">
            <MultiSelect
              values={roleFilter}
              onChange={(v) => setRoleFilter(v as UserRole[])}
              placeholder="Todos os papéis"
              options={[{ id: 'member', label: 'Membro' }, { id: 'admin', label: 'Admin' }]}
            />
          </Field>
          <Field label="Status">
            <MultiSelect
              values={statusFilter}
              onChange={(v) => setStatusFilter(v as ('active' | 'revoked')[])}
              placeholder="Todos os status"
              options={[{ id: 'active', label: 'Ativo' }, { id: 'revoked', label: 'Revogado' }]}
            />
          </Field>
        </FilterMenu>
        <PloomesSyncButton />
        <Button size="sm" onClick={openInvite}>{t('addBtn.user')}</Button>
      </div>

      {/* Active users */}
      {filteredUsers.length === 0 ? (
        <EmptyState
          icon={<UsersGroupIcon className="w-9 h-9" />}
          title={teamDirectory.length === 0 ? 'Nenhum usuário ainda.' : 'Nenhum usuário encontrado com esses filtros.'}
        />
      ) : (
      <div className="rounded-[var(--radius-lg)] border overflow-x-auto mb-6" style={{ borderColor: 'var(--border-default)' }}>
        <table className="w-full text-[13px]">
          <thead>
            <tr style={{ background: 'var(--surface-subtle)' }}>
              {COLUMNS.filter((c) => isVisible(c.key)).map((c) => (
                <th key={c.key} className="text-left px-3 py-2 font-medium whitespace-nowrap" style={{ color: 'var(--text-tertiary)' }} title={COLUMN_HINTS[c.key]}>
                  {SORTABLE.includes(c.key)
                    ? <SortableHeader label={c.label} field={c.key} sortField={sortField} sortDir={sortDir} onSort={toggleSort} />
                    : c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
            {filteredUsers.map((p) => {
              const mine = squadsOf(p.id, squads, squadMembers)
              return (
                <tr key={p.id} onClick={() => setEditing(p.id)} className="cursor-pointer hover:bg-[var(--surface-subtle)] transition-colors" style={{ color: 'var(--text-secondary)' }}>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <AvatarStack people={[{ name: personName(p), avatarUrl: p.avatar_url ?? undefined }]} size={28} />
                      <div className="min-w-0" style={{ maxWidth: 210 }}>
                        <button type="button" className="block max-w-full truncate text-left font-medium" style={{ color: 'var(--text-primary)' }} title={`Editar ${personName(p)}`}>
                          {personName(p)}{p.id === user?.id && <span className="font-normal" style={{ color: 'var(--text-tertiary)' }}> (você)</span>}
                        </button>
                        <span className="block truncate text-[11.5px]" style={{ color: 'var(--text-tertiary)' }} title={p.email ?? undefined}>{p.email}</span>
                      </div>
                    </div>
                  </td>
                  {isVisible('job') && <td className="px-3 py-2.5" style={{ maxWidth: 180 }}>{p.job_title || DASH}</td>}
                  {isVisible('squads') && (
                    <td className="px-3 py-2.5" style={{ maxWidth: 160 }}>
                      {mine.length === 0 ? DASH : (
                        <div className="flex flex-wrap gap-1">{mine.map((q) => <Badge key={q.id} size="sm" title={q.name}>{q.name}</Badge>)}</div>
                      )}
                    </td>
                  )}
                  {isVisible('leader') && <td className="px-3 py-2.5" style={{ maxWidth: 150 }}>{leaderName(p) || DASH}</td>}
                  {isVisible('functions') && <td className="px-3 py-2.5" style={{ maxWidth: 140 }}>{(p.functions ?? []).map((f) => labelOf(USER_FUNCTIONS, f)).join(', ') || DASH}</td>}
                  {isVisible('role') && <td className="px-3 py-2.5 whitespace-nowrap">{p.role === 'admin' ? 'Admin' : 'Membro'}</td>}
                  {isVisible('status') && (
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <StatusDot color={p.active ? 'var(--color-success-text)' : 'var(--color-danger-text)'} label={p.active ? 'Ativo' : 'Revogado'} />
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      )}

      <PersonModal
        personId={editing}
        onClose={() => setEditing(null)}
        nextId={filteredUsers[filteredUsers.findIndex((p) => p.id === editing) + 1]?.id}
        onNext={setEditing}
      />

      {/* Pending invites */}
      {invitedUsers.length > 0 && (
        <div className="oe-card overflow-x-auto">
          <div className="px-4 py-2" style={{ background: 'var(--surface-subtle)' }}>
            <span className="text-xs font-medium" style={{ color: 'var(--text-tertiary)' }}>Convites pendentes</span>
          </div>
          <table className="w-full text-sm">
            <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
              {invitedUsers.map((inv) => (
                <tr key={inv.id}>
                  <td className="px-4 py-3 font-medium" style={{ color: 'var(--text-primary)' }}>{inv.name || '—'}</td>
                  <td className="px-4 py-3" style={{ color: 'var(--text-secondary)' }}>{inv.email}</td>
                  <td className="px-4 py-3">
                    <Badge variant={inv.role === 'admin' ? 'primary' : 'gray'}>{inv.role === 'admin' ? 'Admin' : 'Membro'}</Badge>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button onClick={() => deleteInvite(inv.id)} className="text-xs" style={{ color: 'var(--color-danger-text)' }}>
                      Cancelar convite
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={showInvite}
        title="Convidar usuário"
        onClose={() => setShowInvite(false)}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowInvite(false)}>Cancelar</Button>
            <Button onClick={handleInvite} disabled={!inviteEmail.trim()}>Convidar</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="E-mail" required>
            <Input autoFocus type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="nome@empresa.com" />
          </Field>
          <Field label="Nome">
            <Input value={inviteName} onChange={(e) => setInviteName(e.target.value)} placeholder="Nome completo" />
          </Field>
          <Field label="Papel">
            <Select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as UserRole)}>
              <option value="member">Membro</option>
              <option value="admin">Admin</option>
            </Select>
          </Field>
          <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
            A pessoa só ganha acesso de fato ao entrar com Google usando esse e-mail — o convite só reserva o nome e o papel com antecedência.
          </p>
        </div>
      </Modal>
    </div>
  )
}

export default function UsersPage() {
  const { profile } = useAuthStore()
  const isAdmin = profile?.role === 'admin'

  if (!isAdmin) {
    return (
      <div className="p-8 max-w-screen-xl mx-auto">
        <p className="text-sm" style={{ color: 'var(--text-tertiary)' }}>
          Apenas administradores podem ver esta página.
        </p>
      </div>
    )
  }

  return (
    <div className="p-8 max-w-screen-xl mx-auto">
      <PeoplePanel />
    </div>
  )
}
