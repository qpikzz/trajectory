import type { AuthSnapshot, AuthUser } from './types'

export const DEV_AUTH_STORAGE_KEY = 'trajectory.dev-auth'

const devUser: AuthUser = {
  id: 'dev-user',
  username: 'dev',
  displayName: 'Разработчик',
  role: 'admin',
  plan: 'pro',
  onboardingCompleted: true,
}

export function readDevAuthState(): AuthSnapshot | undefined {
  if (!import.meta.env.DEV) {
    return undefined
  }

  try {
    if (window.localStorage.getItem(DEV_AUTH_STORAGE_KEY) !== '1') {
      return undefined
    }
  } catch {
    return undefined
  }

  return { status: 'authenticated', user: devUser }
}
