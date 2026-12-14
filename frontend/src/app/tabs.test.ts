import { beforeEach, describe, expect, it } from 'vitest'
import {
  MAX_TABS,
  TABS_STORAGE_KEY,
  clearStoredTabs,
  createTab,
  getShellRoute,
  readStoredTabs,
  writeStoredTabs,
} from './tabs'
import { routeDefinitions } from './route-policy'

const shellRoutes = routeDefinitions.filter(
  (route) => route.access === 'auth' && route.id !== 'onboarding',
)

function stored(routes: typeof shellRoutes) {
  return routes.map((route, index) => ({
    routeKey: route.id,
    path: route.path,
    labelKey: route.labelKey,
    lastActiveAt: index,
  }))
}

describe('tabs storage', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
  })

  it('rejects public, admin, onboarding, duplicate and malformed tabs', () => {
    window.sessionStorage.setItem(
      TABS_STORAGE_KEY,
      JSON.stringify([
        { routeKey: 'chat', path: '/chat/', lastActiveAt: 10 },
        { routeKey: 'chat', path: '/chat', lastActiveAt: 11 },
        { routeKey: 'admin', path: '/admin', lastActiveAt: 12 },
        { routeKey: 'chat', path: '/login', lastActiveAt: 13 },
        { routeKey: 'onboarding', path: '/onboarding', lastActiveAt: 14 },
        { routeKey: 'chat', path: '/chat', lastActiveAt: 'nope' },
        null,
      ]),
    )

    expect(readStoredTabs()).toEqual([
      {
        routeKey: 'chat',
        path: '/chat',
        labelKey: 'app.sections.chat',
        lastActiveAt: 10,
      },
    ])
  })

  it('caps restored tabs at the maximum', () => {
    window.sessionStorage.setItem(
      TABS_STORAGE_KEY,
      JSON.stringify(stored(shellRoutes.slice(0, MAX_TABS + 1))),
    )

    expect(readStoredTabs()).toHaveLength(MAX_TABS)
  })

  it('round-trips tabs and clears storage', () => {
    const tabs = [
      createTab(getShellRoute('/')!, '/'),
      createTab(getShellRoute('/chat/')!, '/chat/'),
    ]

    writeStoredTabs(tabs)

    expect(readStoredTabs()).toEqual(tabs)
    clearStoredTabs()
    expect(readStoredTabs()).toEqual([])
  })
})

describe('getShellRoute', () => {
  it('allows authenticated app routes only', () => {
    expect(getShellRoute('/chat/')?.id).toBe('chat')
    expect(getShellRoute('/login')).toBeNull()
    expect(getShellRoute('/onboarding')).toBeNull()
    expect(getShellRoute('/admin')).toBeNull()
    expect(getShellRoute('/unknown')).toBeNull()
  })
})
