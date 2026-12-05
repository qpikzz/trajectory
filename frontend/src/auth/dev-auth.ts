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

export function clearDevAuth(user: AuthUser): boolean {
  if (!import.meta.env.DEV || user.id !== devUser.id) return false
  try {
    window.localStorage.removeItem(DEV_AUTH_STORAGE_KEY)
  } catch {
    // The local preview session can still be cleared in memory.
  }
  return true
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
