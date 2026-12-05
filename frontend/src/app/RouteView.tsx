import { useEffect } from 'react'
import { useAuth } from '../auth/useAuth'
import { AppShell } from '../components/app/AppShell'
import { AppLoading } from '../components/app/AppLoading'
import { useI18n } from '../i18n/useI18n'
import { AdminPlaceholderPage } from '../pages/app/AdminPlaceholderPage'
import { HomePage } from '../pages/app/HomePage'
import { PublicPlaceholderPage } from '../pages/app/PublicPlaceholderPage'
import { SectionPlaceholderPage } from '../pages/app/SectionPlaceholderPage'
import { UiKitPage } from '../pages/dev/UiKitPage'
import { ForbiddenPage, NotFoundPage } from '../pages/errors/ErrorPages'
import { Navigate } from '../router/Navigate'
import { useRouter } from '../router/useRouter'
import {
  ONBOARDING_GUARD_ENABLED,
  resolveRoute,
  type RouteDefinition,
} from './route-policy'

function RouteContent({ route }: { route: RouteDefinition }) {
  if (route.access === 'auth' && route.id !== 'onboarding') {
    return (
      <AppShell>
        {route.id === 'home' ? (
          <HomePage />
        ) : (
          <SectionPlaceholderPage titleKey={route.labelKey} />
        )}
      </AppShell>
    )
  }

  if (route.id === 'login') {
    return (
      <PublicPlaceholderPage
        titleKey="app.sections.login"
        descriptionKey="app.login.description"
      />
    )
  }

  if (route.id === 'onboarding') {
    return (
      <PublicPlaceholderPage
        titleKey="app.sections.onboarding"
        descriptionKey="app.onboarding.description"
      />
    )
  }

  if (route.id === 'admin') {
    return <AdminPlaceholderPage />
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
      return <RouteContent route={decision.route} />
  }
}
