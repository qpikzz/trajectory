import { fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '../../test/render'
import { Sidebar } from './Sidebar'

describe('Sidebar', () => {
  it('renders all navigation routes and marks the active one', () => {
    renderWithProviders(
      <Sidebar activePath="/chat" onNavigate={vi.fn(() => true)} />,
    )

    const nav = screen.getByRole('navigation', { name: 'Боковая навигация' })
    expect(within(nav).getAllByRole('link')).toHaveLength(10)
    expect(within(nav).getByRole('link', { name: 'Чаты' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(within(nav).getByRole('link', { name: 'Главная' })).not.toHaveAttribute(
      'aria-current',
    )
  })

  it('navigates on link click and calls the after-navigate hook', () => {
    const onNavigate = vi.fn(() => true)
    const onAfterNavigate = vi.fn()

    renderWithProviders(
      <Sidebar
        activePath="/chat"
        onNavigate={onNavigate}
        onAfterNavigate={onAfterNavigate}
      />,
    )

    fireEvent.click(screen.getByRole('link', { name: 'Заметки' }))
    expect(onNavigate).toHaveBeenCalledWith('/notes')
    expect(onAfterNavigate).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('link', { name: 'Новая заметка' }))
    expect(onNavigate).toHaveBeenLastCalledWith('/notes?new=1')
  })

  it('does not call the after-navigate hook when navigation is blocked', () => {
    const onNavigate = vi.fn(() => false)
    const onAfterNavigate = vi.fn()

    renderWithProviders(
      <Sidebar
        activePath="/chat"
        onNavigate={onNavigate}
        onAfterNavigate={onAfterNavigate}
      />,
    )

    fireEvent.click(screen.getByRole('link', { name: 'Настройки' }))
    expect(onNavigate).toHaveBeenCalledWith('/settings')
    expect(onAfterNavigate).not.toHaveBeenCalled()
  })

  it('toggles the collapsed navigation state', () => {
    const onToggleCollapsed = vi.fn()

    renderWithProviders(
      <Sidebar
        activePath="/"
        collapsed={false}
        showCollapseToggle
        onToggleCollapsed={onToggleCollapsed}
        onNavigate={vi.fn(() => true)}
      />,
    )

    fireEvent.click(
      screen.getByRole('button', { name: 'Свернуть навигацию' }),
    )
    expect(onToggleCollapsed).toHaveBeenCalledTimes(1)
  })
})
