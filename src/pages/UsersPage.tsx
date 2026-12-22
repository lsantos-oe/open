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
import { SearchableSelect } from '@/components/ui/SearchableSelect'
import { EmptyState } from '@/components/ui/EmptyState'
import { UsersGroupIcon } from '@/components/ui/icons'
import { useSort } from '@/hooks/useSort'
import { useColumnVisibility, ColumnDef } from '@/hooks/useColumnVisibility'
import type { UserRole, DbProfile, UserFunction } from '@/types/database'
import { USER_FUNCTIONS } from '@/utils/playbook'

const COLUMNS: ColumnDef[] = [
  { key: 'name', label: 'Nome', locked: true },
  { key: 'email', label: 'E-mail' },
  { key: 'role', label: 'Papel' },
  { key: 'functions', label: 'Função' },
  { key: 'leader', label: 'Líder' },
  { key: 'status', label: 'Status' },
]

/** Full users management UI (active users table + pending invites + invite modal),
 *  reused as-is by the standalone /users route and by the "Usuários" tab in Configurações. */
export function UsersManagementPanel() {
  const { t } = useTranslation()
  const { teamDirectory, invitedUsers, inviteUser, deleteInvite, updateProfileRole, updateProfileLeader, setProfileActive, updateProfileFunctions } = useAppStore()
  const isAdmin = useAuthStore((s) => s.profile?.role === 'admin')
  const { user } = useAuthStore()

  const [showInvite, setShowInvite] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteName, setInviteName] = useState('')
  const [inviteRole, setInviteRole] = useState<UserRole>('member')

  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState<UserRole[]>([])
  const [statusFilter, setStatusFilter] = useState<('active' | 'revoked')[]>([])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return teamDirectory.filter((p) => {
      if (roleFilter.length > 0 && !roleFilter.includes(p.role)) return false
      if (statusFilter.length > 0) {
        const status = p.active ? 'active' : 'revoked'
        if (!statusFilter.includes(status)) return false
      }
      if (!q) return true
      return (p.name ?? '').toLowerCase().includes(q) || (p.email ?? '').toLowerCase().includes(q)
    })
  }, [teamDirectory, query, roleFilter, statusFilter])

  const { sortField, sortDir, toggleSort, sortItems } = useSort<DbProfile>({
    name: (p) => p.name ?? p.email ?? '',
    email: (p) => p.email ?? '',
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
          placeholder="Buscar por nome ou e-mail..."
        />
        <div className="flex-1" />
        <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{teamDirectory.length} com acesso · {invitedUsers.length} convite(s) pendente(s)</span>
        <ColumnsMenu columns={COLUMNS} isVisible={isVisible} onToggle={toggleColumn} />
        <FilterMenu
          activeCount={roleFilter.length + statusFilter.length}
          onClear={() => { setRoleFilter([]); setStatusFilter([]) }}
        >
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
        <Button size="sm" onClick={openInvite}>{t('addBtn.user')}</Button>
      </div>

      {/* Active users */}
      {filteredUsers.length === 0 ? (
        <EmptyState
          icon={<UsersGroupIcon className="w-9 h-9" />}
          title={teamDirectory.length === 0 ? 'Nenhum usuário ainda.' : 'Nenhum usuário encontrado com esses filtros.'}
        />
      ) : (
      <div className="rounded-[var(--radius-lg)] border overflow-hidden mb-6" style={{ borderColor: 'var(--border-default)' }}>
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10">
            <tr style={{ background: 'var(--surface-subtle)' }}>
              <th className="text-left px-4 py-2 font-medium" style={{ color: 'var(--text-tertiary)' }}>
                <SortableHeader label="Nome" field="name" sortField={sortField} sortDir={sortDir} onSort={toggleSort} />
              </th>
              {isVisible('email') && (
                <th className="text-left px-4 py-2 font-medium" style={{ color: 'var(--text-tertiary)' }}>
                  <SortableHeader label="E-mail" field="email" sortField={sortField} sortDir={sortDir} onSort={toggleSort} />
                </th>
              )}
              {isVisible('role') && (
                <th className="text-left px-4 py-2 font-medium" style={{ color: 'var(--text-tertiary)' }}>
                  <SortableHeader label="Papel" field="role" sortField={sortField} sortDir={sortDir} onSort={toggleSort} />
                </th>
              )}
              {isVisible('functions') && (
                <th className="text-left px-4 py-2 font-medium" style={{ color: 'var(--text-tertiary)' }} title="Função de trabalho no playbook de OE (não muda o acesso)">
                  Função
                </th>
              )}
              {isVisible('leader') && (
                <th className="text-left px-4 py-2 font-medium" style={{ color: 'var(--text-tertiary)' }} title="Aprova férias, folgas e créditos desta pessoa">
                  Líder
                </th>
              )}
              {isVisible('status') && (
                <th className="text-left px-4 py-2 font-medium" style={{ color: 'var(--text-tertiary)' }}>
                  <SortableHeader label="Status" field="status" sortField={sortField} sortDir={sortDir} onSort={toggleSort} />
                </th>
              )}
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: 'var(--border-default)' }}>
            {filteredUsers.map((p) => {
              const isSelf = p.id === user?.id
              return (
                <tr key={p.id}>
                  <td className="px-4 py-3 font-medium" style={{ color: 'var(--text-primary)', maxWidth: 220 }}>
                    <div className="flex items-center gap-2 min-w-0">
                      <AvatarStack people={[{ name: p.name ?? p.email ?? '', avatarUrl: p.avatar_url ?? undefined }]} size={24} />
                      <span className="truncate" title={p.name ?? undefined}>{p.name ?? '—'}</span>
                      {isSelf && <span className="text-xs shrink-0" style={{ color: 'var(--text-tertiary)' }}>(você)</span>}
                    </div>
                  </td>
                  {isVisible('email') && (
                    <td className="px-4 py-3 truncate" style={{ color: 'var(--text-secondary)', maxWidth: 200 }} title={p.email ?? undefined}>{p.email}</td>
                  )}
                  {isVisible('role') && (
                    <td className="px-4 py-3">
                      <Select
                        value={p.role}
                        disabled={isSelf}
                        onChange={(e) => updateProfileRole(p.id, e.target.value as UserRole)}
                      >
                        <option value="member">Membro</option>
                        <option value="admin">Admin</option>
                      </Select>
                    </td>
                  )}
                  {isVisible('functions') && (
                    <td className="px-4 py-3" style={{ minWidth: 180 }}>
                      <MultiSelect
                        values={p.functions ?? []}
                        onChange={(ids) => updateProfileFunctions(p.id, ids as UserFunction[])}
                        options={USER_FUNCTIONS.map((f) => ({ id: f.id, label: f.label }))}
                        placeholder="—"
                        disabled={!isAdmin && !isSelf}
                      />
                    </td>
                  )}
                  {isVisible('leader') && (
                    <td className="px-4 py-3" style={{ minWidth: 180 }}>
                      <SearchableSelect
                        value={p.leader_id ?? ''}
                        onChange={(id) => { if (id !== (p.leader_id ?? '')) updateProfileLeader(p.id, id || null) }}
                        options={teamDirectory.filter((l) => l.id !== p.id && (l.active || l.id === p.leader_id)).map((l) => ({ id: l.id, label: l.name ?? l.email ?? '—' }))}
                        emptyOptionLabel="Sem líder"
                        placeholder="Sem líder"
                        disabled={!isAdmin}
                      />
                    </td>
                  )}
                  {isVisible('status') && (
                    <td className="px-4 py-3">
                      <StatusDot color={p.active ? 'var(--color-success-text)' : 'var(--color-danger-text)'} label={p.active ? 'Ativo' : 'Revogado'} />
                    </td>
                  )}
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => setProfileActive(p.id, !p.active)}
                      disabled={isSelf}
                      className="text-xs disabled:opacity-40"
                      style={{ color: p.active ? 'var(--color-danger-text)' : 'var(--color-success-text)' }}
                    >
                      {p.active ? 'Revogar acesso' : 'Reativar'}
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      )}

      {/* Pending invites */}
      {invitedUsers.length > 0 && (
        <div className="oe-card overflow-hidden">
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
      <UsersManagementPanel />
    </div>
  )
}
