import { screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuthSnapshot } from '../auth/types'
import { RouteView } from './RouteView'
import { renderWithProviders } from '../test/render'

const USER: AuthSnapshot = {
  status: 'authenticated',
  user: {
    id: 'mvp-user', username: 'student', displayName: 'Student', role: 'user',
    plan: 'free', onboardingCompleted: true,
  },
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function installMvpApi() {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    const path = url.pathname
    if (path === '/api/v1/auth/csrf') return Response.json({ csrf_token: 'mvp-csrf' })
    if (path === '/api/v1/achievements/catalog') return Response.json({ items: [] })
    if (path === '/api/v1/achievements/me') return Response.json({ items: [], next_cursor: null })
    if (path === '/api/v1/achievements/me/progress') return Response.json({ total_xp: 0, level: 1, status_key: 'new', next_level_xp: 100, earned_count: 0, version: 0 })
    if (path === '/api/v1/wallet') return Response.json({ balance: 25, version: 1, currency: 'coin' })
    if (path === '/api/v1/wallet/catalog') return Response.json({ items: [] })
    if (path === '/api/v1/wallet/owned') return Response.json({ items: [] })
    if (path === '/api/v1/storage/tree') return Response.json({ nodes: [] })
    if (path === '/api/v1/storage/quota') return Response.json({ limit_bytes: 1000, used_bytes: 0, reserved_bytes: 0, upload_allowed: true })
    if (path === '/api/v1/subjects') return Response.json({ items: [] })
    if (path === '/api/v1/semesters') return Response.json({ items: [] })
    if (path === '/api/v1/profile/me/achievements') return Response.json({ achievements: [] })
    if (init?.method === 'POST' || init?.method === 'PATCH') return Response.json({})
    return Response.json({})
  }))
}

describe('MVP acceptance smoke', () => {
  it('lets a completed student reach the core private MVP sections', async () => {
    installMvpApi()
    const view = renderWithProviders(<RouteView />, { initialPath: '/achievements', auth: USER, locale: 'ru' })
    expect(await screen.findByRole('heading', { name: 'Достижения' })).toBeInTheDocument()

    view.unmount()
    const shop = renderWithProviders(<RouteView />, { initialPath: '/shop', auth: USER, locale: 'ru' })
    expect(await screen.findByRole('heading', { name: 'Магазин' })).toBeInTheDocument()

    shop.unmount()
    renderWithProviders(<RouteView />, { initialPath: '/storage', auth: USER, locale: 'ru' })
    expect(await screen.findByRole('heading', { name: 'Хранилище' })).toBeInTheDocument()
  })
})
