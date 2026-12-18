import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RouteView } from '../../app/RouteView'
import type { AuthSnapshot } from '../../auth/types'
import { renderWithProviders } from '../../test/render'

const ADMIN_USER: AuthSnapshot = {
  status: 'authenticated',
  user: {
    id: 'admin-1', username: 'admin', displayName: 'Admin', role: 'admin',
    plan: 'pro', onboardingCompleted: true,
  },
}

type Call = {
  path: string
  method: string
  headers: Headers
  body: Record<string, unknown> | undefined
  search: URLSearchParams
}

function installFetch(handler: (call: Call) => Response | undefined) {
  const calls: Call[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    const call: Call = {
      path: url.pathname,
      method: (init?.method ?? 'GET').toUpperCase(),
      headers: new Headers(init?.headers),
      body: init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined,
      search: url.searchParams,
    }
    calls.push(call)
    return handler(call) ?? Response.json({})
  }))
  return calls
}

const USER = {
  id: 'target-1', username: 'student_one', email_masked: 's***@example.ru',
  status: 'active', plan: 'free', created_at: '2026-12-01T10:00:00Z',
  last_active_at: '2026-12-16T09:00:00Z', usage_summary: { tokens_used: 10, tokens_limit: 100 },
}

function csrf(call: Call) {
  return call.path === '/api/v1/auth/csrf' ? Response.json({ csrf_token: 'csrf' }) : undefined
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('admin UI (FE-14-14-004)', () => {
  it('renders dashboard metrics, table alternative and suppressed cohort state', async () => {
    const calls = installFetch((call) => csrf(call)
      ?? (call.path === '/api/v1/admin/metrics' ? Response.json({
        period: '7d', grain: 'day', registrations: 12, active_users: 7,
        llm_tokens: [{ plan: 'free', tokens: 1000 }, { plan: 'pro', tokens: 250 }],
        errors: [{ code: 'LLM_TIMEOUT', count: 2 }],
      }) : undefined))

    renderWithProviders(<RouteView />, { initialPath: '/admin', auth: ADMIN_USER, locale: 'ru' })

    expect(await screen.findByRole('heading', { name: 'Операционная сводка' })).toBeInTheDocument()
    expect(await screen.findByText('Регистрации')).toBeInTheDocument()
    expect(screen.getByText('12')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Использование LLM по тарифам' })).toBeInTheDocument()
    expect(screen.getByText('LLM_TIMEOUT')).toBeInTheDocument()
    const metrics = calls.find((call) => call.path === '/api/v1/admin/metrics')
    expect(metrics?.search.get('period')).toBe('7d')
    expect(metrics?.search.get('grain')).toBe('day')

    expect(screen.getByRole('link', { name: 'Пользователи' })).toHaveAttribute('href', '/admin/users')
  })

  it('shows an honest empty state and retry on server error', async () => {
    let mode = 'error'
    installFetch((call) => {
      const base = csrf(call)
      if (base) return base
      if (call.path === '/api/v1/admin/metrics') {
        if (mode === 'error') return Response.json({ error: { code: 'INTERNAL_ERROR' } }, { status: 500 })
        return Response.json({
          period: '30d', grain: 'week', registrations: 0, active_users: 0,
          llm_tokens: [], errors: [], cohort_suppressed: true,
        })
      }
      return undefined
    })
    renderWithProviders(<RouteView />, { initialPath: '/admin', auth: ADMIN_USER, locale: 'ru' })
    expect(await screen.findByText('Не удалось выполнить запрос.')).toBeInTheDocument()
    mode = 'suppressed'
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(await screen.findByText('Часть значений скрыта из-за малого размера когорты.')).toBeInTheDocument()
  })

  it('searches users, opens details, and blocks with step-up and reason', async () => {
    const calls = installFetch((call) => {
      if (csrf(call)) return csrf(call)
      if (call.path === '/api/v1/admin/users') return Response.json({ items: [USER], next_cursor: null })
      if (call.path === '/api/v1/admin/reauth') {
        return Response.json({ reauth_token: 'reauth-1', expires_in: 600 })
      }
      if (call.path === '/api/v1/admin/users/target-1/block') {
        return Response.json({ id: 'target-1', status: 'disabled', updated_at: '2026-12-16T10:00:00Z' })
      }
      return undefined
    })
    renderWithProviders(<RouteView />, { initialPath: '/admin/users', auth: ADMIN_USER, locale: 'ru' })

    fireEvent.change(await screen.findByLabelText('Поиск по username или email'), {
      target: { value: 'student_one' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Найти' }))
    expect(await screen.findByText('student_one')).toBeInTheDocument()
    expect(screen.getByText('s***@example.ru')).toHaveAttribute('aria-label', 'Чувствительное поле: email показан в маске')

    fireEvent.click(screen.getByRole('link', { name: 'Открыть' }))
    expect(await screen.findByText('Действия')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Заблокировать' }))

    fireEvent.change(await screen.findByLabelText(/Пароль/), { target: { value: 'secret-pass' } })
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить' }))

    await waitFor(() => expect(
      calls.some((call) => call.path === '/api/v1/admin/users/target-1/block'),
    ).toBe(true))
    const block = calls.find((call) => call.path === '/api/v1/admin/users/target-1/block')!
    expect(block.method).toBe('POST')
    expect(block.headers.get('X-Reauth-Token')).toBe('reauth-1')
    expect(block.body).toEqual({ reason_code: 'policy' })
    expect(await screen.findByText('Действие выполнено.')).toBeInTheDocument()
  })

  it('reviews a moderation event without exposing content endpoints', async () => {
    const calls = installFetch((call) => {
      if (csrf(call)) return csrf(call)
      if (call.path === '/api/v1/admin/moderation') {
        return Response.json({ items: [{
          event_id: 'event-1', kind: 'safety', category: 'self_harm', level: 'L2',
          status: 'queued', created_at: '2026-12-16T09:00:00Z',
        }], next_cursor: null })
      }
      if (call.path === '/api/v1/admin/moderation/event-1') {
        return Response.json({
          event_id: 'event-1', kind: 'safety', category: 'self_harm', level: 'L2',
          status: 'queued', created_at: '2026-12-16T09:00:00Z', fragment: 'redacted text',
          reason_code: 'L2_RISK', target_user_id: 'target-1',
        })
      }
      if (call.path === '/api/v1/admin/reauth') return Response.json({ reauth_token: 'reauth-2', expires_in: 600 })
      if (call.path === '/api/v1/admin/moderation/event-1/review') {
        return Response.json({ event_id: 'event-1', status: 'reviewed', reviewed_at: '2026-12-16T10:00:00Z' })
      }
      return undefined
    })
    renderWithProviders(<RouteView />, { initialPath: '/admin/moderation', auth: ADMIN_USER, locale: 'ru' })

    fireEvent.click(await screen.findByRole('button', { name: 'event-1' }))
    expect(await screen.findByText('redacted text')).toBeInTheDocument()
    expect(screen.getByText('Показаны только безопасные метаданные.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Проверено' }))
    fireEvent.change(await screen.findByLabelText(/Пароль/), { target: { value: 'secret-pass' } })
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить' }))

    await waitFor(() => expect(
      calls.some((call) => call.path === '/api/v1/admin/moderation/event-1/review'),
    ).toBe(true))
    const review = calls.find((call) => call.path === '/api/v1/admin/moderation/event-1/review')!
    expect(review.body).toEqual({ decision: 'reviewed', reason_code: 'policy' })
    expect(review.headers.get('X-Reauth-Token')).toBe('reauth-2')
    expect(await screen.findByText('Решение сохранено.')).toBeInTheDocument()
    expect(calls.some((call) => call.path.includes('/documents'))).toBe(false)
  })

  it('loads audit entries, filters them and opens allowlisted metadata', async () => {
    const calls = installFetch((call) => {
      if (csrf(call)) return csrf(call)
      if (call.path === '/api/v1/admin/audit') {
        return Response.json({ items: [{
          id: 'audit-1', created_at: '2026-12-16T09:00:00Z', actor_ref: 'admin-ref',
          target_ref: 'target-ref', action: 'block_user', result_code: 'OK',
          reason_code: 'policy', ip_truncated: '203.0.113.0/24', metadata: { status: 'disabled' },
        }], next_cursor: null })
      }
      return undefined
    })
    renderWithProviders(<RouteView />, { initialPath: '/admin/audit', auth: ADMIN_USER, locale: 'ru' })

    expect(await screen.findByText('block_user')).toBeInTheDocument()
    expect(screen.getByText('Только чтение. Записи append-only, без содержимого пользователей.')).toBeInTheDocument()
    expect(screen.getByText('203.0.113.0/24')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Действие'), { target: { value: 'block_user' } })
    fireEvent.change(screen.getByLabelText('С'), { target: { value: '2026-12-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Применить' }))
    await waitFor(() => {
      const last = calls.filter((call) => call.path === '/api/v1/admin/audit').at(-1)
      expect(last?.search.get('action')).toBe('block_user')
      expect(last?.search.get('from')).toBe('2026-12-01')
    })

    fireEvent.click(screen.getByRole('button', { name: /2026/ }))
    expect(screen.getByText('Метаданные')).toBeInTheDocument()
    expect(screen.getByText(/"status": "disabled"/)).toBeInTheDocument()
  })

  it('keeps admin routes forbidden for regular users', () => {
    renderWithProviders(<RouteView />, {
      initialPath: '/admin',
      auth: { status: 'authenticated', user: { ...ADMIN_USER.user!, role: 'user' } },
      locale: 'ru',
    })
    expect(screen.getByRole('heading', { name: 'Доступ запрещён' })).toBeInTheDocument()
  })

  it('supports the complete administrator navigation smoke flow', async () => {
    installFetch((call) => {
      if (csrf(call)) return csrf(call)
      if (call.path === '/api/v1/admin/metrics') return Response.json({
        period: '7d', grain: 'day', registrations: 0, active_users: 0,
        llm_tokens: [], errors: [], cohort_suppressed: true,
      })
      if (call.path === '/api/v1/admin/users') return Response.json({ items: [], next_cursor: null })
      if (call.path === '/api/v1/admin/moderation') return Response.json({ items: [], next_cursor: null })
      if (call.path === '/api/v1/admin/audit') return Response.json({ items: [], next_cursor: null })
      return undefined
    })
    renderWithProviders(<RouteView />, { initialPath: '/admin', auth: ADMIN_USER, locale: 'ru' })

    expect(await screen.findByRole('heading', { name: 'Операционная сводка' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Пользователи' }))
    expect(await screen.findByRole('heading', { name: 'Пользователи' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Модерация' }))
    expect(await screen.findByRole('heading', { name: 'Модерация' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Аудит' }))
    expect(await screen.findByRole('heading', { name: 'Журнал аудита' })).toBeInTheDocument()
  })
})
