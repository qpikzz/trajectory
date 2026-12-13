import { describe, expect, it } from 'vitest'
import type { AuthSnapshot } from '../auth/types'
import {
  isOnboardingExempt,
  resolveRoute,
} from './route-policy'

const anonymous: AuthSnapshot = { status: 'anonymous', user: null }

const authenticatedUser: AuthSnapshot = {
  status: 'authenticated',
  user: {
    id: 'user-1',
    username: 'student',
    displayName: 'Student',
    role: 'user',
    plan: 'free',
    onboardingCompleted: false,
  },
}

const authenticatedAdmin: AuthSnapshot = {
  status: 'authenticated',
  user: {
    id: 'admin-1',
    username: 'admin',
    displayName: 'Admin',
    role: 'admin',
    plan: 'pro',
    onboardingCompleted: true,
  },
}

describe('resolveRoute', () => {
  it('redirects an anonymous user from app sections to login', () => {
    expect(resolveRoute('/', anonymous)).toEqual({
      kind: 'redirect',
      to: '/login',
    })
    expect(resolveRoute('/chat', anonymous)).toEqual({
      kind: 'redirect',
      to: '/login',
    })
  })

  it('allows anonymous access to public routes', () => {
    expect(resolveRoute('/login', anonymous).kind).toBe('render')
    expect(resolveRoute('/login/2fa', anonymous).kind).toBe('render')
    expect(resolveRoute('/register/verify', anonymous).kind).toBe('render')
  })

  it('renders app sections for an authenticated user', () => {
    expect(resolveRoute('/chat', authenticatedUser).kind).toBe('render')
  })

  it('shows loading while the session is being restored', () => {
    expect(
      resolveRoute('/chat', { status: 'loading', user: null }).kind,
    ).toBe('loading')
  })

  it('forbids admin routes for a regular user', () => {
    expect(resolveRoute('/admin', authenticatedUser).kind).toBe('forbidden')
    expect(resolveRoute('/admin/users', authenticatedUser).kind).toBe(
      'forbidden',
    )
  })

  it('renders admin routes for an admin', () => {
    expect(resolveRoute('/admin/users', authenticatedAdmin).kind).toBe('render')
  })

  it('returns not found for unknown routes', () => {
    expect(resolveRoute('/unknown', authenticatedUser).kind).toBe('not-found')
  })

  it('keeps the onboarding redirect disabled by default', () => {
    expect(resolveRoute('/chat', authenticatedUser).kind).toBe('render')
  })

  it('redirects to onboarding when the guard is enabled', () => {
    expect(
      resolveRoute('/chat', authenticatedUser, {
        onboardingGuardEnabled: true,
      }),
    ).toEqual({ kind: 'redirect', to: '/onboarding' })
  })

  it('allows completed onboarding through the guard', () => {
    expect(
      resolveRoute(
        '/chat',
        {
          status: 'authenticated',
          user: { ...authenticatedUser.user!, onboardingCompleted: true },
        },
        { onboardingGuardEnabled: true },
      ).kind,
    ).toBe('render')
  })

  it('exempts an admin from the onboarding guard', () => {
    expect(
      resolveRoute(
        '/chat',
        {
          status: 'authenticated',
          user: { ...authenticatedAdmin.user!, onboardingCompleted: false },
        },
        { onboardingGuardEnabled: true },
      ).kind,
    ).toBe('render')
  })
})

describe('isOnboardingExempt', () => {
  it('recognizes settings privacy, export and delete paths', () => {
    expect(isOnboardingExempt('/settings/privacy')).toBe(true)
    expect(isOnboardingExempt('/settings/export')).toBe(true)
    expect(isOnboardingExempt('/settings/delete')).toBe(true)
    expect(isOnboardingExempt('/settings')).toBe(false)
  })
})
