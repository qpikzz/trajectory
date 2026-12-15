import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RouteView } from '../../app/RouteView'
import { UserMenu } from '../../components/app/UserMenu'
import { renderWithProviders } from '../../test/render'
import { PlansPage } from './PlansPage'

const matrix = {
  version: 'v0.1',
  payment_status: 'payment_in_development',
  plans: ['free', 'plus', 'pro'].map((id, index) => ({
    id, model_class: ['basic', 'standard', 'advanced'][index],
    daily_tokens: 1200 * (index + 1), monthly_tokens: 12_000 * (index + 1),
    extra_chats: 2 * (index + 1), storage_bytes: 104857600 * (index + 1),
    max_file_bytes: 1048576, indexing_budget: 50000, exports_per_hour: 1, export_max_bytes: 10485760,
  })),
}

const usage = {
  tokens_used: 1200, tokens_limit: 2400, storage_used_bytes: 45000, storage_limit_bytes: 209715200,
  extra_chats_used: 6, extra_chats_limit: 4,
}

afterEach(() => vi.unstubAllGlobals())

describe('plans', () => {
  it('renders public comparison without calling personal endpoints or offering checkout', async () => {
    const fetch = vi.fn(async () => Response.json(matrix))
    vi.stubGlobal('fetch', fetch)
    renderWithProviders(<RouteView />, { initialPath: '/plans', auth: { status: 'anonymous', user: null } })
    await screen.findByText('Оплата в разработке')
    const table = screen.getByRole('table', { name: 'Сравнение тарифов' })
    expect(within(table).getByRole('columnheader', { name: 'Plus' })).toBeInTheDocument()
    expect(within(table).getByRole('rowheader', { name: 'Дополнительные чаты' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Pro' })).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledWith('/api/v1/billing/plans', expect.objectContaining({ cache: 'no-store' }))
    expect(screen.queryByRole('button', { name: /Купить|Оплатить/ })).not.toBeInTheDocument()
  })

  it('shows actual usage after downgrade and updates the badge from the server plan', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/billing/plans')) return Response.json(matrix)
      if (url.endsWith('/billing/me')) return Response.json({ plan: 'plus', usage })
      if (url.endsWith('/llm/usage')) return Response.json({ plan: 'plus', reset_at: '2099-01-01T10:00:00Z' })
      return new Response(null, { status: 404 })
    }))
    renderWithProviders(<><UserMenu /><PlansPage /></>, { initialPath: '/plans' })
    const menu = screen.getByRole('button', { name: 'Меню пользователя' })
    expect(within(menu).queryByText('Бесплатный')).not.toBeInTheDocument()
    await screen.findByRole('heading', { name: 'Ваш тариф — Plus' })
    expect(screen.getAllByRole('progressbar')).toHaveLength(3)
    expect(screen.getByText('6 из 4')).toBeInTheDocument()
    expect(screen.getByText(/Лимит превышен/)).toBeInTheDocument()
    expect(within(menu).getByText('Plus')).toBeInTheDocument()
    expect(screen.getByText(/Обновится/)).toBeInTheDocument()
  })

  it('reads legacy PostgreSQL byte totals and offers an admin request without changing the plan', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/billing/plans')) return Response.json(matrix)
      return Response.json({ plan: 'free', usage: { ...usage, storage_used_bytes: '1024' } })
    }))
    renderWithProviders(<PlansPage />)
    const meter = await screen.findByRole('progressbar', { name: 'Хранилище' })
    expect(meter).toHaveAttribute('aria-valuenow', '1024')
    fireEvent.click(await screen.findByRole('button', { name: 'Выбрать Plus' }))
    expect(screen.getByText(/Хочу подключить тариф Plus/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать Pro' }))
    expect(screen.getByText(/Хочу подключить тариф Pro/)).toBeVisible()
    expect(screen.queryByText(/Хочу подключить тариф Plus/)).toBeNull()
    expect(screen.getByRole('heading', { name: 'Ваш тариф — Бесплатный' })).toBeVisible()
  })

  it('retries only the failed personal summary and leaves a valid comparison on screen', async () => {
    let count = 0
    const fetch = vi.fn(async (url: string) => {
      if (url.endsWith('/billing/plans')) return Response.json(matrix)
      if (url.endsWith('/billing/me')) {
        count += 1
        if (count === 1) return new Response(null, { status: 503 })
        return Response.json({ plan: 'plus', usage })
      }
      return Response.json({ plan: 'plus', reset_at: null })
    })
    vi.stubGlobal('fetch', fetch)
    renderWithProviders(<PlansPage />)
    const comparison = await screen.findByRole('table')
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить расход')
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(await screen.findByRole('heading', { name: 'Ваш тариф — Plus' })).toBeVisible()
    expect(screen.getByRole('table')).toBe(comparison)
    expect(fetch.mock.calls.filter(([url]) => url.endsWith('/billing/plans'))).toHaveLength(1)
    expect(count).toBe(2)
  })

  it('hides an invalid matrix, supports retry and skips platform tokens for own keys', async () => {
    let invalid = true
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/billing/plans')) return Response.json(invalid ? { ...matrix, plans: [] } : matrix)
      return Response.json({ plan: 'pro', usage: { ...usage, tokens_used: null, tokens_limit: null } })
    }))
    renderWithProviders(<PlansPage />, { locale: 'en' })
    await screen.findByRole('alert')
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    invalid = false
    fireEvent.click(screen.getByRole('button'))
    await screen.findByRole('table')
    expect(screen.getAllByRole('progressbar')).toHaveLength(2)
    expect(screen.getByText('Payments are in development')).toBeInTheDocument()
  })
})
