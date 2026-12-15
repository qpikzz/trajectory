import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { RouteView } from '../../app/RouteView'
import { routeDefinitions } from '../../app/route-policy'
import {
  TABS_STORAGE_KEY,
  createTab,
  readStoredTabs,
  writeStoredTabs,
  type AppTab,
} from '../../app/tabs'
import { renderWithProviders } from '../../test/render'

const shellRoutes = routeDefinitions.filter(
  (route) => route.access === 'auth' && route.id !== 'onboarding',
)

function tab(id: string, path?: string): AppTab {
  const route = shellRoutes.find((item) => item.id === id)
  if (!route) {
    throw new Error(`Unknown route: ${id}`)
  }
  return createTab(route, path ?? route.path)
}

function seed(tabs: AppTab[]) {
  writeStoredTabs(tabs)
}

function openTabs() {
  const nav = screen.getByRole('navigation', { name: 'Открытые вкладки' })
  return within(nav)
    .getAllByRole('button')
    .filter((button) => !button.getAttribute('aria-label'))
}

function appTab(name: string) {
  const nav = screen.getByRole('navigation', { name: 'Открытые вкладки' })
  return within(nav).getByRole('button', { name })
}

describe('AppShell', () => {
  it('changes the interface language without opening the user menu', async () => {
    renderWithProviders(<RouteView />, { initialPath: '/chat', locale: 'zh' })

    const language = screen.getByRole('group', { name: '语言' })
    expect(within(language).getByRole('button', { name: 'Русский' })).toHaveAttribute('lang', 'ru')
    expect(within(language).getByRole('button', { name: 'English' })).toHaveAttribute('lang', 'en')
    expect(within(language).getByRole('button', { name: '中文' })).toHaveAttribute('lang', 'zh')

    fireEvent.click(within(language).getByRole('button', { name: 'Русский' }))
    expect(await screen.findByRole('heading', { name: 'Чаты' })).toBeInTheDocument()
    expect(document.documentElement.lang).toBe('ru')
  })

  it('restores tabs from session storage and marks the current one active', async () => {
    seed([tab('home', '/'), tab('chat')])

    renderWithProviders(<RouteView />, { initialPath: '/chat' })

    expect(
      await screen.findByRole('heading', { name: 'Чаты' }),
    ).toBeInTheDocument()
    expect(openTabs().map((item) => item.textContent)).toEqual([
      'Главная',
      'Чаты',
    ])
    expect(appTab('Чаты')).toHaveAttribute('aria-current', 'page')
  })

  it('opens a new tab when navigating inside the shell', async () => {
    seed([tab('chat')])

    renderWithProviders(<RouteView />, { initialPath: '/chat' })

    fireEvent.click(screen.getByRole('tab', { name: 'Элементы' }))
    fireEvent.click(screen.getByRole('link', { name: 'Расписание' }))

    expect(
      await screen.findByRole('heading', { name: 'Расписание' }),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(openTabs()).toHaveLength(2)
    })
    expect(appTab('Расписание')).toHaveAttribute('aria-current', 'page')
    expect(readStoredTabs()).toHaveLength(2)
  })

  it('returns to the first home action without pushing another copy of the page', async () => {
    renderWithProviders(<RouteView />, { initialPath: '/' })
    const home = await screen.findByRole('link', { name: 'Перейти: Главная' })
    const length = window.history.length
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    try {
      fireEvent.click(home)
      expect(scroll).toHaveBeenCalledWith({ top: 0, behavior: 'instant' })
      expect(screen.getByRole('main')).toHaveFocus()
      expect(window.history.length).toBe(length)
    } finally {
      scroll.mockRestore()
    }
  })

  it('opens tariffs through the account menu and closes the mobile drawer', async () => {
    seed([tab('chat')])
    renderWithProviders(<RouteView />, { initialPath: '/chat' })
    fireEvent.click(screen.getByRole('button', { name: 'Открыть навигацию' }))
    const drawer = await screen.findByRole('dialog', { name: 'Боковая навигация' })
    fireEvent.click(within(drawer).getByRole('button', { name: 'Меню пользователя' }))
    const menu = within(drawer).getByRole('dialog', { name: 'Меню пользователя' })
    fireEvent.click(within(menu).getByRole('link', { name: 'Тарифы' }))
    expect(await screen.findByRole('heading', { name: 'Тарифы', level: 1 })).toBeVisible()
    expect(screen.queryByRole('dialog', { name: 'Боковая навигация' })).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
  })

  it('closes the mobile drawer on navigation and focuses the content', async () => {
    seed([tab('chat')])

    renderWithProviders(<RouteView />, { initialPath: '/chat' })

    fireEvent.click(
      screen.getByRole('button', { name: 'Открыть навигацию' }),
    )

    const drawer = await screen.findByRole('dialog', {
      name: 'Боковая навигация',
    })
    fireEvent.click(within(drawer).getByRole('tab', { name: 'Элементы' }))
    fireEvent.click(within(drawer).getByRole('link', { name: 'Расписание' }))

    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Боковая навигация' }),
      ).toBeNull()
    })
    expect(
      await screen.findByRole('heading', { name: 'Расписание' }),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByRole('main')).toHaveFocus()
    })
  })

  it('blocks opening a thirteenth tab and shows a toast', async () => {
    seed(
      shellRoutes
        .filter((route) => route.id !== 'schedule')
        .slice(0, 12)
        .map((route) => createTab(route, route.path)),
    )

    renderWithProviders(<RouteView />, { initialPath: '/chat' })

    fireEvent.click(screen.getByRole('tab', { name: 'Элементы' }))
    fireEvent.click(screen.getByRole('link', { name: 'Расписание' }))

    expect(
      await screen.findByText(
        'Открыто максимальное число вкладок — 12. Закройте одну из вкладок.',
      ),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(openTabs()).toHaveLength(12)
    })
    expect(appTab('Чаты')).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('heading', { name: 'Расписание' })).toBeNull()
  })

  it('closes the active tab and activates the next one', async () => {
    seed([tab('home', '/'), tab('chat'), tab('plan')])

    renderWithProviders(<RouteView />, { initialPath: '/chat' })

    fireEvent.click(
      screen.getByRole('button', { name: 'Закрыть вкладку Чаты' }),
    )

    expect(
      await screen.findByRole('heading', { name: 'План учёбы' }),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(openTabs().map((item) => item.textContent)).toEqual(
        ['Главная', 'Расписание'],
      )
    })
  })

  it('opens the home tab after closing the last tab', async () => {
    seed([tab('chat')])

    renderWithProviders(<RouteView />, { initialPath: '/chat' })

    fireEvent.click(
      screen.getByRole('button', { name: 'Закрыть вкладку Чаты' }),
    )

    expect(
      await screen.findByRole('heading', {
        name: 'С возвращением, Student',
      }),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(openTabs().map((item) => item.textContent)).toEqual(
        ['Главная'],
      )
    })
    expect(window.sessionStorage.getItem(TABS_STORAGE_KEY)).toContain(
      'app.sections.home',
    )
  })
})
