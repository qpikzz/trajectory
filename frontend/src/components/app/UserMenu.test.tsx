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

  it('changes the interface language from the menu', async () => {
    renderWithProviders(<UserMenu />)

    fireEvent.click(
      screen.getByRole('button', { name: 'Меню пользователя' }),
    )
    fireEvent.change(screen.getByLabelText('Язык'), {
      target: { value: 'en' },
    })

    await waitFor(() => {
      expect(document.documentElement.lang).toBe('en')
    })
    expect(
      screen.getByRole('button', { name: 'User menu' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Русский' })).toHaveAttribute('lang', 'ru')
    expect(screen.getByRole('option', { name: 'English' })).toHaveAttribute('lang', 'en')
    expect(screen.getByRole('option', { name: '中文' })).toHaveAttribute('lang', 'zh')
  })

  it('logs out, clears session data and navigates to login', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ csrf_token: 'csrf-fixture' }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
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
  })
})
