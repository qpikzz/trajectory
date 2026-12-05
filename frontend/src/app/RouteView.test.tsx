import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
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
  it('redirects a visitor without a session to the login placeholder', async () => {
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
