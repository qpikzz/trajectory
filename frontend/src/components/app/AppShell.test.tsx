import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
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
    expect(screen.getAllByRole('tab').map((item) => item.textContent)).toEqual([
      'Главная',
      'Чаты',
    ])
    expect(screen.getByRole('tab', { name: 'Чаты' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
  })

  it('opens a new tab when navigating inside the shell', async () => {
    seed([tab('chat')])

    renderWithProviders(<RouteView />, { initialPath: '/chat' })

    fireEvent.click(screen.getByRole('link', { name: 'Заметки' }))

    expect(
      await screen.findByRole('heading', { name: 'Заметки' }),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getAllByRole('tab')).toHaveLength(2)
    })
    expect(screen.getByRole('tab', { name: 'Заметки' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(readStoredTabs()).toHaveLength(2)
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
    fireEvent.click(within(drawer).getByRole('link', { name: 'Заметки' }))

    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Боковая навигация' }),
      ).toBeNull()
    })
    expect(
      await screen.findByRole('heading', { name: 'Заметки' }),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByRole('tabpanel')).toHaveFocus()
    })
  })

  it('blocks opening a thirteenth tab and shows a toast', async () => {
    seed(shellRoutes.slice(0, 12).map((route) => createTab(route, route.path)))

    renderWithProviders(<RouteView />, { initialPath: '/chat' })

    fireEvent.click(screen.getByRole('link', { name: 'Настройки' }))

    expect(
      await screen.findByText(
        'Открыто максимальное число вкладок — 12. Закройте одну из вкладок.',
      ),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getAllByRole('tab')).toHaveLength(12)
    })
    expect(screen.getByRole('tab', { name: 'Чаты' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(screen.queryByRole('heading', { name: 'Настройки' })).toBeNull()
  })

  it('closes the active tab and activates the next one', async () => {
    seed([tab('home', '/'), tab('chat'), tab('plan')])

    renderWithProviders(<RouteView />, { initialPath: '/chat' })

    fireEvent.click(
      screen.getByRole('button', { name: 'Закрыть вкладку Чаты' }),
    )

    expect(
      await screen.findByRole('heading', { name: 'План и расписание' }),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getAllByRole('tab').map((item) => item.textContent)).toEqual(
        ['Главная', 'План'],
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
      expect(screen.getAllByRole('tab').map((item) => item.textContent)).toEqual(
        ['Главная'],
      )
    })
    expect(window.sessionStorage.getItem(TABS_STORAGE_KEY)).toContain(
      'app.sections.home',
    )
  })
})
