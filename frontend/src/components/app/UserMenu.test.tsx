import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TABS_STORAGE_KEY } from '../../app/tabs'
import { clearCsrfToken } from '../../auth/api'
import { useAuth } from '../../auth/useAuth'
import { renderWithProviders } from '../../test/render'
import { UserMenu } from './UserMenu'

function AuthProbe() {
  const { status } = useAuth()
  return <span data-testid="auth-status">{status}</span>
}

afterEach(() => {
  clearCsrfToken()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('UserMenu', () => {
  it('opens the menu and closes it with Escape', () => {
    renderWithProviders(<UserMenu />)

    const button = screen.getByRole('button', { name: 'Меню пользователя' })
    fireEvent.click(button)

    expect(
      screen.getByRole('dialog', { name: 'Меню пользователя' }),
    ).toBeInTheDocument()
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getAllByText('Student')).toHaveLength(2)
    expect(screen.getAllByText('@student')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Выйти' })).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })

    expect(
      screen.queryByRole('dialog', { name: 'Меню пользователя' }),
    ).toBeNull()
    expect(button).toHaveFocus()
  })

  it('opens account routes from the menu', () => {
    renderWithProviders(<UserMenu />)

    fireEvent.click(
      screen.getByRole('button', { name: 'Меню пользователя' }),
    )
    const dialog = screen.getByRole('dialog', { name: 'Меню пользователя' })

    expect(screen.getByRole('link', { name: 'Профиль' })).toHaveAttribute('href', '/profile')
    expect(screen.getByRole('link', { name: 'Настройки' })).toHaveAttribute('href', '/settings')
    expect(screen.getByRole('link', { name: 'Тарифы' })).toHaveAttribute('href', '/plans')
    expect(dialog).toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: 'Настройки' }))
    expect(window.location.pathname).toBe('/settings')
    expect(screen.queryByRole('dialog', { name: 'Меню пользователя' })).toBeNull()
  })

  it('logs out, clears session data and navigates to login', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ csrf_token: 'csrf-fixture' }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    const staticCache = 'trajectory-static-precache-v2-http://localhost/'
    const deleteCache = vi.fn().mockResolvedValue(true)
    vi.stubGlobal('caches', {
      keys: vi.fn().mockResolvedValue([staticCache, 'legacy-cache']),
      delete: deleteCache,
    })
    window.sessionStorage.setItem(TABS_STORAGE_KEY, 'stored-tabs')
    window.sessionStorage.setItem('other', 'value')

    renderWithProviders(
      <>
        <UserMenu />
        <AuthProbe />
      </>,
    )

    fireEvent.click(
      screen.getByRole('button', { name: 'Меню пользователя' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Выйти' }))

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('anonymous')
    })
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/auth/logout', expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      headers: expect.any(Headers),
    }))
    const logoutRequest = fetchMock.mock.calls[1]?.[1] as RequestInit
    expect(new Headers(logoutRequest.headers).get('X-CSRF-Token')).toBe('csrf-fixture')
    expect(window.sessionStorage.getItem(TABS_STORAGE_KEY)).toBeNull()
    expect(window.sessionStorage.getItem('other')).toBeNull()
    expect(deleteCache).toHaveBeenCalledExactlyOnceWith('legacy-cache')
  })

  it('still clears local state and caches when the logout request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    const deleteCache = vi.fn().mockResolvedValue(true)
    vi.stubGlobal('caches', {
      keys: vi.fn().mockResolvedValue(['trajectory-static']),
      delete: deleteCache,
    })
    window.sessionStorage.setItem(TABS_STORAGE_KEY, 'stored-tabs')
    window.sessionStorage.setItem('other', 'value')

    renderWithProviders(
      <>
        <UserMenu />
        <AuthProbe />
      </>,
    )

    fireEvent.click(
      screen.getByRole('button', { name: 'Меню пользователя' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Выйти' }))

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('anonymous')
    })
    expect(window.sessionStorage.getItem(TABS_STORAGE_KEY)).toBeNull()
    expect(window.sessionStorage.getItem('other')).toBeNull()
    expect(deleteCache).toHaveBeenCalledWith('trajectory-static')
  })
})
