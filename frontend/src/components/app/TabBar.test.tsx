import { fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTab, type AppTab } from '../../app/tabs'
import { routeDefinitions } from '../../app/route-policy'
import { renderWithProviders } from '../../test/render'
import { TabBar } from './TabBar'

const shellRoutes = routeDefinitions.filter(
  (route) => route.access === 'auth' && route.id !== 'onboarding',
)

function tab(id: string): AppTab {
  const route = shellRoutes.find((item) => item.id === id)
  if (!route) {
    throw new Error(`Unknown route: ${id}`)
  }
  return createTab(route, route.path)
}

const tabs = [tab('home'), tab('chat'), tab('notes')]

afterEach(() => {
  vi.restoreAllMocks()
})

describe('TabBar', () => {
  it('exposes only the active tab in the tab order', () => {
    renderWithProviders(
      <TabBar
        tabs={tabs}
        activePath="/chat"
        onActivate={vi.fn()}
        onClose={vi.fn()}
      />,
    )

    expect(screen.getByRole('button', { name: 'Чаты' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(screen.getByRole('button', { name: 'Чаты' })).toHaveAttribute(
      'tabindex',
      '0',
    )
    expect(screen.getByRole('button', { name: 'Главная' })).toHaveAttribute(
      'tabindex',
      '-1',
    )
  })

  it('moves between tabs with arrow, Home and End keys', () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(
      (callback: FrameRequestCallback) => {
        callback(0)
        return 0
      },
    )
    const onActivate = vi.fn()

    renderWithProviders(
      <TabBar
        tabs={tabs}
        activePath="/chat"
        onActivate={onActivate}
        onClose={vi.fn()}
      />,
    )

    const chat = screen.getByRole('button', { name: 'Чаты' })

    fireEvent.keyDown(chat, { key: 'ArrowRight' })
    expect(onActivate).toHaveBeenLastCalledWith('/notes')

    fireEvent.keyDown(chat, { key: 'ArrowLeft' })
    expect(onActivate).toHaveBeenLastCalledWith('/')

    fireEvent.keyDown(chat, { key: 'End' })
    expect(onActivate).toHaveBeenLastCalledWith('/notes')

    fireEvent.keyDown(chat, { key: 'Home' })
    expect(onActivate).toHaveBeenLastCalledWith('/')
  })

  it('closes a tab with Delete and with the close button', () => {
    const onClose = vi.fn()

    renderWithProviders(
      <TabBar
        tabs={tabs}
        activePath="/chat"
        onActivate={vi.fn()}
        onClose={onClose}
      />,
    )

    fireEvent.keyDown(screen.getByRole('button', { name: 'Чаты' }), {
      key: 'Delete',
    })
    expect(onClose).toHaveBeenLastCalledWith('/chat')

    fireEvent.click(
      screen.getByRole('button', { name: 'Закрыть вкладку Заметки' }),
    )
    expect(onClose).toHaveBeenLastCalledWith('/notes')
  })
})
