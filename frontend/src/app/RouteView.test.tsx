import { fireEvent, render, screen, within } from '@testing-library/react'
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
    fireEvent.click(screen.getByRole('tab', { name: 'Элементы' }))
    expect(
      screen.getByRole('navigation', { name: 'Боковая навигация' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Главная' }),
    ).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Открытые вкладки' })
    expect(within(nav).getByRole('button', { name: 'Чаты' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('loads the private profile and saves its editable fields', async () => {
    const user = userEvent.setup()
    const initialProfile = {
      display_name: 'Student', username: 'student', avatar_id: 'avatar_1',
      theme_id: 'theme_default', background_id: null, frame_id: null,
      privacy_mode: 'private', share_url: null, plan: 'free', plan_badge: null,
      interests: [{
        interest_area_id: 'interest-1', slug: 'math', name_key: 'catalog.interest.math',
        group: 'stem', is_primary: true, custom_text: null,
      }],
      primary_interest_area_id: 'interest-1', showcase: [], achievements_available_count: 0,
      username_next_change_at: null,
    }
    const updatedProfile = { ...initialProfile, display_name: 'Мария Ли', avatar_id: 'avatar_3' }
    clearCsrfToken()
    const requests = vi.spyOn(globalThis, 'fetch').mockImplementation(async (path, options) => {
      if (path === '/api/v1/auth/csrf') return Response.json({ csrf_token: 'csrf-fixture' })
      if (path === '/api/v1/profile/me') {
        return Response.json(options?.method === 'PATCH' ? updatedProfile : initialProfile)
      }
      if (path === '/api/v1/profile/themes') {
        return Response.json({ themes: [{
          id: 'theme_default', name_key: 'profile.theme.default',
          background_token: 'profile.bg.default', accent_token: 'profile.accent.default',
          frame_token: 'profile.frame.default', required_plan: null,
        }] })
      }
      if (path === '/api/v1/profile/avatars') {
        return Response.json({ avatars: [1, 2, 3, 4].map((index) => ({
          id: 'avatar_' + index, asset_path: '/avatars/avatar_' + index + '.svg',
          alt_text_key: 'profile.avatar.' + index + '.alt',
        })) })
      }
      if (path === '/api/v1/profile/me/achievements') return Response.json({ achievements: [] })
      if (typeof path === 'string' && path.startsWith('/api/v1/wallet/catalog')) {
        return Response.json({ error: 'not_found' }, { status: 404 })
      }
      throw new Error('Unexpected request: ' + path)
    })
    try {
      renderRoute('/profile', authenticatedUser)
      expect(await screen.findByText('Приватный профиль')).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'Имя и аватар' })).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'Витрина достижений' })).toBeInTheDocument()
      expect(screen.getByText('Математика')).toBeInTheDocument()
      const form = screen.getByRole('form', { name: 'Имя и аватар' })
      expect(within(form).getAllByRole('radio')).toHaveLength(4)
      expect(screen.getByText('Бесплатный')).toBeInTheDocument()
      expect(within(form).getByRole('button', { name: 'Сохранить' })).toBeDisabled()
      const name = within(form).getByRole('textbox', { name: 'Имя' })
      await user.clear(name)
      await user.type(name, 'Мария Ли')
      await user.click(within(form).getByRole('radio', { name: 'Луна' }))
      await user.click(within(form).getByRole('button', { name: 'Сохранить' }))

      expect(await within(form).findByText('Профиль сохранён')).toBeInTheDocument()
      expect(name).toHaveValue('Мария Ли')
      expect(within(form).getByRole('radio', { name: 'Луна' })).toBeChecked()
      expect(within(form).getByRole('button', { name: 'Сохранить' })).toBeDisabled()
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

  it('uploads a file into the selected folder and shows its processing status', async () => {
    const user = userEvent.setup()
    const folder = { id: 'notes-folder', kind: 'folder', name: 'Учёба', is_system: false }
    let uploaded = false
    clearCsrfToken()
    const fetches = vi.spyOn(globalThis, 'fetch').mockImplementation(async (path, options) => {
      if (path === '/api/v1/auth/csrf') return Response.json({ csrf_token: 'csrf-fixture' })
      if (path === '/api/v1/storage/quota') {
        return Response.json({ limit_bytes: 104857600, used_bytes: 0, reserved_bytes: 0, upload_allowed: true })
      }
      if (typeof path === 'string' && path.startsWith('/api/v1/notes?')) return Response.json({ items: [], next_cursor: null })
      if (path === '/api/v1/storage/tree') return Response.json({ nodes: [folder] })
      if (path === '/api/v1/storage/tree?parent_id=notes-folder') {
        return Response.json({ nodes: uploaded ? [{
          id: 'file-node', document_id: 'doc-1', kind: 'document', name: 'lecture.md',
          status: 'parsing', size_bytes: 7, is_system: false,
        }] : [] })
      }
      if (path === '/api/v1/storage/documents' && options?.method === 'POST') {
        const headers = new Headers(options.headers)
        expect(headers.get('X-Document-Size')).toBe('7')
        expect(headers.get('X-CSRF-Token')).toBe('csrf-fixture')
        expect((options.body as FormData).get('parent_id')).toBe('notes-folder')
        uploaded = true
        return Response.json({ document_id: 'doc-1' }, { status: 202 })
      }
      throw new Error('Unexpected request: ' + path)
    })
    try {
      renderRoute('/storage', authenticatedUser)
      const main = screen.getByRole('main')
      await user.click(await within(main).findByText('Учёба'))
      await user.click(within(main).getByRole('button', { name: 'Открыть' }))
      expect(await within(main).findByText('Папка пуста')).toBeInTheDocument()
      await user.upload(within(main).getByLabelText('Загрузить файл'), new File(['# Topic'], 'lecture.md', { type: 'text/markdown' }))
      expect((await within(main).findAllByText('lecture.md')).length).toBeGreaterThan(0)
      expect(within(main).getAllByText('Извлекается текст').length).toBeGreaterThan(0)
    } finally {
      clearCsrfToken()
      fetches.mockRestore()
    }
  })

  it('renders a public profile by share link without private fields', async () => {
    const requests = vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
      if (path === '/api/v1/public/profiles/share-token') {
        return Response.json({
          avatar_id: 'avatar_2',
          display_name: 'Мария Ли',
          username: 'student',
          interests: [{ slug: 'math', name_key: 'catalog.interest.math', is_primary: true, custom_text: null }],
          theme_id: 'theme_ocean',
          background_id: null,
          frame_id: null,
          showcase: [{
            achievement_id: 'achievement-1',
            title_key: 'profile.achievements.items.first_topic_mastered.title',
            icon: 'star',
            earned_at: '2026-02-01T10:00:00Z',
          }],
          plan_badge: 'plus',
        })
      }
      if (path === '/api/v1/profile/themes') {
        return Response.json({ themes: [{
          id: 'theme_ocean', name_key: 'profile.theme.ocean',
          background_token: 'profile.bg.ocean', accent_token: 'profile.accent.ocean',
          frame_token: 'profile.frame.default', required_plan: null,
        }] })
      }
      throw new Error('Unexpected request: ' + path)
    })
    try {
      renderRoute('/p/share-token')
      expect(await screen.findByRole('heading', { name: 'Мария Ли' })).toBeInTheDocument()
      expect(screen.getByText('@student')).toBeInTheDocument()
      expect(screen.getByText('Plus')).toBeInTheDocument()
      expect(screen.getByText('Математика')).toBeInTheDocument()
      expect(screen.getByText('Первая тема')).toBeInTheDocument()
      expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex,nofollow')
      expect(screen.queryByText(/@example\.com/)).not.toBeInTheDocument()
    } finally {
      requests.mockRestore()
    }
  })

  it('shows the same not found state for an unavailable share link', async () => {
    const requests = vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
      if (path === '/api/v1/profile/themes') return Response.json({ themes: [] })
      if (path === '/api/v1/public/profiles/revoked-token') {
        return Response.json({ error: 'not_found', code: 'PUBLIC_PROFILE_NOT_FOUND' }, { status: 404 })
      }
      throw new Error('Unexpected request: ' + path)
    })
    try {
      renderRoute('/p/revoked-token')
      expect(await screen.findByRole('heading', { name: 'Профиль недоступен' })).toBeInTheDocument()
      expect(screen.getByText('Ссылка недействительна или больше не работает.')).toBeInTheDocument()
    } finally {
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
