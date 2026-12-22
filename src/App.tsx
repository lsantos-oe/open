import { useEffect } from 'react'
import { Routes, Route } from 'react-router-dom'
import i18n from '@/i18n'
import { Layout } from '@/components/layout/Layout'
import { ProtectedRoute } from '@/components/ProtectedRoute'
import { useAuthStore } from '@/stores/useAuthStore'
import { useAppStore } from '@/store/useAppStore'
import { useAiStore } from '@/stores/useAiStore'
import { supabase } from '@/lib/supabase'
import DashboardPage from '@/pages/DashboardPage'
import ProjectsPage from '@/pages/ProjectsPage'
import ProjectDetailPage from '@/pages/ProjectDetailPage'
import SettingsPage from '@/pages/SettingsPage'
import TemplateEditorPage from '@/pages/TemplateEditorPage'
import TasksPage from '@/pages/TasksPage'
import ClientGroupDetailPage from '@/pages/ClientGroupDetailPage'
import ClientsPage from '@/pages/ClientsPage'
import ResolveCodePage from '@/pages/ResolveCodePage'
import ClientDetailPage from '@/pages/ClientDetailPage'
import ContactsPage from '@/pages/ContactsPage'
import IncidentsPage from '@/pages/IncidentsPage'
import IncidentDetailPage from '@/pages/IncidentDetailPage'
import UsersPage from '@/pages/UsersPage'
import GuidePage from '@/pages/GuidePage'
import ImportPage from '@/pages/ImportPage'
import RetrosPage from '@/pages/RetrosPage'
import RetroDetailPage from '@/pages/RetroDetailPage'
import TimeOffPage from '@/pages/TimeOffPage'
import LoginPage from '@/pages/LoginPage'
import AuthCallback from '@/pages/AuthCallback'
import PublicReportPage from '@/pages/PublicReportPage'
import AiMemoriesPage from '@/pages/AiMemoriesPage'

// Mede cada etapa do carregamento inicial (console: "[open:carga]") para achar o que está lento.
async function timedLoad(name: string, fn: () => Promise<unknown>) {
  const t0 = performance.now()
  try {
    await fn()
  } finally {
    console.info(`[open:carga] ${name}: ${Math.round(performance.now() - t0)} ms`)
  }
}

export default function App() {
  const defaultLanguage = useAppStore((s) => s.settings.defaultLanguage)

  useEffect(() => {
    if (defaultLanguage && defaultLanguage !== i18n.language) i18n.changeLanguage(defaultLanguage)
  }, [defaultLanguage])

  useEffect(() => {
    let cancelled = false
    let unsubscribe: (() => void) | undefined

    // 1. Explicit session check on mount — reliable, doesn't wait for onAuthStateChange.
    useAuthStore.getState().initialize().then(async () => {
      const user = useAuthStore.getState().user
      if (user) {
        // Sequential, not Promise.all: every supabase.from() call re-derives its
        // auth header via auth.getSession(), which goes through gotrue-js's
        // session lock (see @supabase/auth-js lib/locks.js). Firing all of these
        // at once makes multiple calls race to acquire that lock in the same
        // tick, which is exactly what trips its "lock stolen by another
        // request" failure mode and can make every load below reject.
        const app = useAppStore.getState()
        await timedLoad('projetos', () => app.loadProjects())
        await timedLoad('configurações', () => app.loadSettings())
        await timedLoad('equipe', () => app.loadTeamDirectory())
        await timedLoad('convites', () => app.loadInvitedUsers())
        await timedLoad('notificações', () => app.loadNotifications())
        app.subscribeNotifications()
        await timedLoad('clientes', () => app.loadClients())
        await timedLoad('incidentes', () => app.loadIncidents())
        await timedLoad('playbook', () => app.loadPlaybook())
        await timedLoad('contatos', () => app.loadContacts())
        await timedLoad('grupos de clientes', () => app.loadClientGroups())
        await timedLoad('tarefas soltas', () => app.loadStandaloneTasks())
        await timedLoad('tarefas canceladas', () => app.loadCancelledTasks())
        await timedLoad('assistente', () => useAiStore.getState().loadHasKey())
      }

      if (cancelled) return

      // 2. Watch for subsequent auth events (SIGNED_IN, SIGNED_OUT, TOKEN_REFRESHED).
      // Registered only after the initial getSession() above has fully resolved —
      // subscribing earlier lets a SIGNED_IN event fired mid-exchange (e.g. the
      // OAuth callback landing here) race that same call for gotrue-js's session lock.
      const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
        if (session?.user) {
          useAuthStore.getState().loadProfile().then(async () => {
            // Sequential for the same reason as the initial load above — avoid
            // a stampede of concurrent auth.getSession() calls fighting over
            // gotrue-js's session lock.
            await useAppStore.getState().loadProjects()
            await useAppStore.getState().loadSettings()
            await useAppStore.getState().loadTeamDirectory()
            await useAppStore.getState().loadInvitedUsers()
            await useAppStore.getState().loadNotifications()
            useAppStore.getState().subscribeNotifications()
          })
        } else {
          useAppStore.getState().unsubscribeNotifications()
          useAuthStore.setState({ user: null, profile: null, loading: false })
        }
      })
      unsubscribe = () => subscription.unsubscribe()
    })

    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [])

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/auth/callback" element={<AuthCallback />} />
      <Route path="/report/:projectId/:fileId" element={<PublicReportPage />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<Layout />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/portfolio" element={<ProjectsPage />} />
          <Route path="/r/:code" element={<ResolveCodePage />} />
          <Route path="/wallet" element={<ClientsPage />} />
          <Route path="/wallet/groups/:id" element={<ClientGroupDetailPage />} />
          <Route path="/wallet/:id" element={<ClientDetailPage />} />
          <Route path="/contacts" element={<ContactsPage />} />
          <Route path="/support" element={<IncidentsPage />} />
          <Route path="/support/:id" element={<IncidentDetailPage />} />
          <Route path="/tasks" element={<TasksPage />} />
          <Route path="/projects/:id" element={<ProjectDetailPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/settings/assistant" element={<AiMemoriesPage />} />
          <Route path="/import" element={<ImportPage />} />
          <Route path="/retros" element={<RetrosPage />} />
          <Route path="/retros/:id" element={<RetroDetailPage />} />
          <Route path="/time-off" element={<TimeOffPage />} />
          <Route path="/users" element={<UsersPage />} />
          <Route path="/guide" element={<GuidePage />} />
          <Route path="/settings/templates/:templateId" element={<TemplateEditorPage />} />
        </Route>
      </Route>
    </Routes>
  )
}
