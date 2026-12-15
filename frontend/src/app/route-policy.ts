import type { AuthSnapshot } from '../auth/types'
import { normalizePath } from '../router/location'
import { noteIdFromPath } from '../pages/app/note-path'

export type RouteAccess = 'public' | 'guest' | 'auth' | 'admin'

export interface RouteDefinition {
  id: string
  path: string
  labelKey: string
  access: RouteAccess
  onboardingRequired: boolean
  nav: boolean
  prefix?: boolean
}

export const ONBOARDING_GUARD_ENABLED = true

export const routeDefinitions: RouteDefinition[] = [
  {
    id: 'login',
    path: '/login',
    labelKey: 'app.sections.login',
    access: 'guest',
    onboardingRequired: false,
    nav: false,
  },
  {
    id: 'login-2fa',
    path: '/login/2fa',
    labelKey: 'auth.code.twoFactor.title',
    access: 'public',
    onboardingRequired: false,
    nav: false,
  },
  {
    id: 'register',
    path: '/register',
    labelKey: 'auth.register.title',
    access: 'guest',
    onboardingRequired: false,
    nav: false,
  },
  {
    id: 'verify-email',
    path: '/register/verify',
    labelKey: 'auth.code.verifyEmail.title',
    access: 'public',
    onboardingRequired: false,
    nav: false,
  },
  {
    id: 'privacy',
    path: '/privacy',
    labelKey: 'auth.legal.privacy',
    access: 'public',
    onboardingRequired: false,
    nav: false,
  },
  {
    id: 'terms',
    path: '/terms',
    labelKey: 'auth.legal.terms',
    access: 'public',
    onboardingRequired: false,
    nav: false,
  },
  {
    id: 'onboarding',
    path: '/onboarding',
    labelKey: 'app.sections.onboarding',
    access: 'auth',
    onboardingRequired: false,
    nav: false,
  },
  {
    id: 'home',
    path: '/',
    labelKey: 'app.sections.home',
    access: 'auth',
    onboardingRequired: true,
    nav: true,
  },
  {
    id: 'guide',
    path: '/guide',
    labelKey: 'guide.title',
    access: 'auth',
    onboardingRequired: true,
    nav: false,
  },
  {
    id: 'chat',
    path: '/chat',
    labelKey: 'app.sections.chat',
    access: 'auth',
    onboardingRequired: true,
    nav: true,
  },
  {
    id: 'storage',
    path: '/storage',
    labelKey: 'app.sections.storage',
    access: 'auth',
    onboardingRequired: true,
    nav: true,
  },
  {
    id: 'notes',
    path: '/notes',
    labelKey: 'app.sections.notes',
    access: 'auth',
    onboardingRequired: true,
    nav: false,
  },
  {
    id: 'plan',
    path: '/plan',
    labelKey: 'app.sections.plan',
    access: 'auth',
    onboardingRequired: true,
    nav: false,
  },
  {
    id: 'schedule',
    path: '/schedule',
    labelKey: 'app.sections.schedule',
    access: 'auth',
    onboardingRequired: true,
    nav: true,
  },
  {
    id: 'curriculum-import',
    path: '/curriculum/import',
    labelKey: 'app.sections.import',
    access: 'auth',
    onboardingRequired: true,
    nav: false,
  },
  {
    id: 'knowledge-check',
    path: '/knowledge-check',
    labelKey: 'app.sections.knowledgeCheck',
    access: 'auth',
    onboardingRequired: true,
    nav: false,
    prefix: true,
  },
  {
    id: 'achievements',
    path: '/achievements',
    labelKey: 'app.sections.achievements',
    access: 'auth',
    onboardingRequired: true,
    nav: false,
  },
  {
    id: 'shop',
    path: '/shop',
    labelKey: 'app.sections.shop',
    access: 'auth',
    onboardingRequired: true,
    nav: false,
  },
  {
    id: 'subjects',
    path: '/subjects',
    labelKey: 'app.sections.subjects',
    access: 'auth',
    onboardingRequired: true,
    nav: true,
  },
  {
    id: 'progress',
    path: '/progress',
    labelKey: 'app.sections.progress',
    access: 'auth',
    onboardingRequired: true,
    nav: true,
  },
  {
    id: 'profile',
    path: '/profile',
    labelKey: 'app.sections.profile',
    access: 'auth',
    onboardingRequired: true,
    nav: false,
  },
  {
    id: 'profile-public',
    path: '/p',
    labelKey: 'profile.public.title',
    access: 'public',
    onboardingRequired: false,
    nav: false,
    prefix: true,
  },
  {
    id: 'settings',
    path: '/settings',
    labelKey: 'app.sections.settings',
    access: 'auth',
    onboardingRequired: true,
    nav: false,
  },
  {
    id: 'settings-privacy',
    path: '/settings/privacy',
    labelKey: 'settings.privacy',
    access: 'auth',
    onboardingRequired: true,
    nav: false,
  },
  {
    id: 'settings-export',
    path: '/settings/export',
    labelKey: 'settings.export',
    access: 'auth',
    onboardingRequired: true,
    nav: false,
  },
  {
    id: 'settings-delete',
    path: '/settings/delete',
    labelKey: 'settings.delete',
    access: 'auth',
    onboardingRequired: true,
    nav: false,
  },
  {
    id: 'plans',
    path: '/plans',
    labelKey: 'app.sections.plans',
    access: 'public',
    onboardingRequired: false,
    nav: false,
  },
  {
    id: 'admin',
    path: '/admin',
    labelKey: 'app.sections.admin',
    access: 'admin',
    onboardingRequired: false,
    nav: false,
    prefix: true,
  },
]

export const onboardingExemptPaths = [
  '/settings/privacy',
  '/settings/export',
  '/settings/delete',
]

export function matchRoute(pathname: string): RouteDefinition | null {
  const normalized = normalizePath(pathname)
  for (const route of routeDefinitions) {
    if (route.id === 'notes' && noteIdFromPath(normalized)) {
      return route
    }
    if (route.prefix) {
      if (normalized === route.path || normalized.startsWith(`${route.path}/`)) {
        return route
      }
    } else if (normalized === route.path) {
      return route
    }
  }
  return null
}

export function isOnboardingExempt(pathname: string): boolean {
  const normalized = normalizePath(pathname)
  return onboardingExemptPaths.some(
    (path) => normalized === path || normalized.startsWith(`${path}/`),
  )
}

export type RouteDecision =
  | { kind: 'render'; route: RouteDefinition }
  | { kind: 'redirect'; to: string }
  | { kind: 'forbidden'; route: RouteDefinition }
  | { kind: 'not-found' }
  | { kind: 'loading' }

interface ResolveRouteOptions {
  onboardingGuardEnabled?: boolean
}

const LOGIN_PATH = '/login'
const ONBOARDING_PATH = '/onboarding'

export function resolveRoute(
  pathname: string,
  auth: AuthSnapshot,
  options?: ResolveRouteOptions,
): RouteDecision {
  const route = matchRoute(pathname)
  if (!route) {
    return { kind: 'not-found' }
  }

  if (route.id === 'plans' && auth.status === 'authenticated') {
    return { kind: 'render', route: { ...route, access: 'auth' } }
  }

  if (route.access === 'public') {
    return { kind: 'render', route }
  }

  if (auth.status === 'loading') {
    return { kind: 'loading' }
  }

  const onboardingGuardEnabled = options?.onboardingGuardEnabled ?? false
  if (route.access === 'guest') {
    if (auth.status !== 'authenticated' || !auth.user) return { kind: 'render', route }
    return {
      kind: 'redirect',
      to: onboardingGuardEnabled && !auth.user.onboardingCompleted ? ONBOARDING_PATH : '/',
    }
  }

  if (auth.status !== 'authenticated' || !auth.user) {
    return { kind: 'redirect', to: LOGIN_PATH }
  }

  if (route.access === 'admin' && auth.user.role !== 'admin') {
    return { kind: 'forbidden', route }
  }

  if (
    onboardingGuardEnabled &&
    auth.user.role !== 'admin' &&
    route.onboardingRequired &&
    !auth.user.onboardingCompleted &&
    !isOnboardingExempt(pathname)
  ) {
    return { kind: 'redirect', to: ONBOARDING_PATH }
  }

  return { kind: 'render', route }
}
