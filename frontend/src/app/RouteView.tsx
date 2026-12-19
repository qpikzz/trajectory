import { ProgressPage } from '../pages/progress/ProgressPage'
import { lazy, Suspense, useEffect } from 'react'
import { useAuth } from '../auth/useAuth'
import { AppShell } from '../components/app/AppShell'
import { AppLoading } from '../components/app/AppLoading'
import { useI18n } from '../i18n/useI18n'
import { AdminPage } from '../pages/admin/AdminPage'
import { PlansPage } from '../pages/billing/PlansPage'
import { HomePage } from '../pages/app/HomePage'
import { ChatPage } from '../pages/chat/ChatPage'
import { CurriculumImportPage } from '../pages/curriculum/CurriculumImportPage'
import { AchievementsPage } from '../pages/achievements/AchievementsPage'
import { ShopPage } from '../pages/shop/ShopPage'
import { KnowledgeCheckPage } from '../pages/knowledge/KnowledgeCheckPage'
import { noteIdFromPath } from '../pages/app/note-path'
import { SectionPlaceholderPage } from '../pages/app/SectionPlaceholderPage'
import { LoginPage } from '../pages/auth/LoginPage'
import { RegisterPage } from '../pages/auth/RegisterPage'
import { TwoFactorPage } from '../pages/auth/TwoFactorPage'
import { VerifyEmailPage } from '../pages/auth/VerifyEmailPage'
import { OnboardingPage } from '../pages/onboarding/OnboardingPage'
import { PlanPage } from '../pages/plan/PlanPage'
import { ProfilePage } from '../pages/profile/ProfilePage'
import { PublicProfilePage } from '../pages/profile/PublicProfilePage'
import { SchedulePage } from '../pages/schedule/SchedulePage'
import { SubjectsPage } from '../pages/schedule/SubjectsPage'
import { CancellationLink, DeletionGuard } from '../pages/settings/Deletion'
import { StoragePage } from '../pages/storage/StoragePage'
import { UiKitPage } from '../pages/dev/UiKitPage'
import { ForbiddenPage, NotFoundPage } from '../pages/errors/ErrorPages'
import { Navigate } from '../router/Navigate'
import { useRouter } from '../router/useRouter'
import {
  ONBOARDING_GUARD_ENABLED,
  resolveRoute,
  type RouteDefinition,
} from './route-policy'

const SettingsPage = lazy(() => import('../pages/settings/SettingsPage'))
const LegalDocumentPage = lazy(() => import('../pages/auth/LegalDocumentPage'))

function shareToken(pathname: string): string {
  const raw = pathname.replace(/^\/p\/?/, '').replace(/\/+$/, '')
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

function RouteContent({ route }: { route: RouteDefinition }) {
  const { location } = useRouter()
  const settings = route.id === 'settings' || route.id.startsWith('settings-')
  if (route.id === 'profile-public') {
    return <PublicProfilePage token={shareToken(location.pathname)} />
  }
  if (route.access === 'auth' && route.id !== 'onboarding') {
    return (
      <AppShell>
        {({ openTab, refreshNotes, storageRevision }) => route.id === 'home' ? (
          <HomePage />
        ) : settings ? (
          <Suspense fallback={<AppLoading />}><SettingsPage /></Suspense>
        ) : route.id === 'guide' ? (
          null
        ) : route.id === 'chat' ? (
          <ChatPage />
        ) : route.id === 'profile' ? (
          <ProfilePage />
        ) : route.id === 'subjects' ? (
          <SubjectsPage />
        ) : route.id === 'curriculum-import' ? (
          <CurriculumImportPage />
        ) : route.id === 'achievements' ? (
          <AchievementsPage />
        ) : route.id === 'shop' ? (
          <ShopPage />
        ) : route.id === 'plans' ? (
          <PlansPage />
        ) : route.id === 'progress' ? (
          <ProgressPage />
        ) : route.id === 'plan' ? (
          <PlanPage />
        ) : route.id === 'knowledge-check' ? (
          <KnowledgeCheckPage />
        ) : route.id === 'schedule' ? (
          <SchedulePage />
        ) : route.id === 'storage' || (route.id === 'notes' && !noteIdFromPath(location.pathname)) ? (
          <StoragePage key={route.id} notesOnly={route.id === 'notes'} externalRevision={storageRevision} openTab={openTab} onChange={refreshNotes} />
        ) : route.id === 'notes' ? (
          null
        ) : (
          <SectionPlaceholderPage titleKey={route.labelKey} />
        )}
      </AppShell>
    )
  }

  if (route.id === 'plans') return <PlansPage />
  if (route.id === 'login') return <LoginPage />
  if (route.id === 'login-2fa') return <TwoFactorPage />
  if (route.id === 'register') return <RegisterPage />
  if (route.id === 'verify-email') return <VerifyEmailPage />
  if (route.id === 'privacy' || route.id === 'terms') {
    return (
      <Suspense fallback={<AppLoading />}>
        <LegalDocumentPage kind={route.id === 'privacy' ? 'privacy_policy' : 'terms'} />
      </Suspense>
    )
  }

  if (route.id === 'onboarding') {
    return <OnboardingPage />
  }

  if (route.id === 'admin') {
    return <AdminPage />
  }

  return <NotFoundPage />
}

export function RouteView() {
  const { location } = useRouter()
  const auth = useAuth()
  const { t } = useI18n()

  const isDevUiKit =
    import.meta.env.DEV && location.pathname === '/dev/ui-kit'
  const decision = resolveRoute(location.pathname, auth, {
    onboardingGuardEnabled: ONBOARDING_GUARD_ENABLED,
  })

  const titleKey = isDevUiKit
    ? 'common.uiKit.title'
    : decision.kind === 'render'
      ? decision.route.labelKey
      : null

  useEffect(() => {
    const brand = t('common.brand.name')
    document.title = titleKey ? `${t(titleKey)} — ${brand}` : brand
  }, [t, titleKey])

  if (isDevUiKit) {
    return <UiKitPage />
  }

  const token = location.pathname === '/settings/delete' && new URLSearchParams(location.search).get('cancel_token')
  if (token) return <CancellationLink token={token} />

  switch (decision.kind) {
    case 'loading':
      return <AppLoading />
    case 'redirect':
      return <Navigate to={decision.to} />
    case 'forbidden':
      return <ForbiddenPage />
    case 'not-found':
      return <NotFoundPage />
    case 'render':
      return decision.route.access === 'auth' ? (
        <DeletionGuard key={auth.user?.id} settings={location.pathname.startsWith('/settings')}>
          <RouteContent route={decision.route} />
        </DeletionGuard>
      ) : <RouteContent route={decision.route} />
  }
}
