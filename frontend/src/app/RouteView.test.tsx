import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { clearCsrfToken } from '../auth/api'
import { AuthProvider } from '../auth/AuthProvider'
import type { AuthSnapshot } from '../auth/types'
import { ToastProvider } from '../components/ui'
import { I18nProvider } from '../i18n/I18nProvider'
import { RouterProvider } from '../router/RouterProvider'
import { ThemeProvider } from '../theme'
import { RouteView } from './RouteView'

function renderRoute(path: string, initialState?: AuthSnapshot) {
  return render(
    <I18nProvider initialLocale="ru">
      <ThemeProvider>
        <ToastProvider>
          <RouterProvider initialPath={path}>
            <AuthProvider initialState={initialState}>
              <RouteView />
            </AuthProvider>
          </RouterProvider>
        </ToastProvider>
      </ThemeProvider>
    </I18nProvider>,
  )
}

const authenticatedUser: AuthSnapshot = {
  status: 'authenticated',
  user: {
    id: 'user-1',
    username: 'student',
    displayName: 'Student',
    role: 'user',
    plan: 'free',
    onboardingCompleted: true,
  },
}

describe('RouteView', () => {
  it('redirects a visitor without a session to the login form', async () => {
    renderRoute('/chat')

    expect(
      await screen.findByRole('heading', { name: 'Вход' }),
    ).toBeInTheDocument()
  })

  it('renders the app shell for an authenticated user', async () => {
    renderRoute('/chat', authenticatedUser)

    expect(
      await screen.findByRole('heading', { name: 'Чаты' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('navigation', { name: 'Боковая навигация' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Главная' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Чаты' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
  })

  it('loads the private profile and saves its editable fields', async () => {
    const user = userEvent.setup()
    const initialProfile = {
      display_name: 'Student', username: 'student', avatar_id: 'avatar_1',
      privacy_mode: 'private', plan: 'free', plan_badge: null,
    }
    const updatedProfile = { ...initialProfile, display_name: 'Мария Ли', avatar_id: 'avatar_3' }
    clearCsrfToken()
    const requests = vi.spyOn(globalThis, 'fetch').mockImplementation(async (path, options) => {
      if (path === '/api/v1/auth/csrf') return Response.json({ csrf_token: 'csrf-fixture' })
      if (path === '/api/v1/profile/me') {
        return Response.json(options?.method === 'PATCH' ? updatedProfile : initialProfile)
      }
      throw new Error('Unexpected request: ' + path)
    })
    try {
      renderRoute('/profile', authenticatedUser)
      expect(await screen.findByText('Приватный профиль')).toBeInTheDocument()
      expect(screen.getAllByRole('radio')).toHaveLength(4)
      expect(screen.getByText('Бесплатный')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Сохранить' })).toBeDisabled()
      const name = screen.getByRole('textbox', { name: 'Имя' })
      await user.clear(name)
      await user.type(name, 'Мария Ли')
      await user.click(screen.getByRole('radio', { name: 'Луна' }))
      await user.click(screen.getByRole('button', { name: 'Сохранить' }))

      expect(await screen.findByText('Профиль сохранён')).toBeInTheDocument()
      expect(name).toHaveValue('Мария Ли')
      expect(screen.getByRole('radio', { name: 'Луна' })).toBeChecked()
      expect(screen.getByRole('button', { name: 'Сохранить' })).toBeDisabled()
      const request = requests.mock.calls.find(([, options]) => options?.method === 'PATCH')
      if (!request) throw new Error('Profile PATCH was not sent')
      const [path, options] = request
      expect(path).toBe('/api/v1/profile/me')
      expect(new Headers(options?.headers).get('X-CSRF-Token')).toBe('csrf-fixture')
      expect(JSON.parse(String(options?.body))).toEqual({
        display_name: 'Мария Ли', avatar_id: 'avatar_3',
      })
    } finally {
      clearCsrfToken()
      requests.mockRestore()
    }
  })

  it('shows a forbidden page for a regular user on an admin route', async () => {
    renderRoute('/admin', authenticatedUser)

    expect(
      await screen.findByRole('heading', { name: 'Доступ запрещён' }),
    ).toBeInTheDocument()
  })

  it('renders a not found page for unknown routes', async () => {
    renderRoute('/unknown', authenticatedUser)

    expect(
      await screen.findByRole('heading', { name: 'Не найдено' }),
    ).toBeInTheDocument()
  })
})
