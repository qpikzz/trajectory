import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '../../test/render'
import { RouteDock } from './RouteDock'

describe('mobile study dock', () => {
  it('uses the real section links and delegates a normal click to the guarded router', () => {
    const follow = vi.fn(() => true)
    renderWithProviders(<RouteDock path="/" onNavigate={follow} />)
    const schedule = screen.getByRole('link', { name: 'Перейти: Расписание' })
    expect(schedule).toHaveAttribute('href', '/schedule')
    expect(screen.getByRole('link', { name: 'Перейти: Главная' })).toHaveAttribute('aria-current', 'page')
    fireEvent.click(schedule)
    expect(follow).toHaveBeenCalledWith('/schedule')
  })

  it.each([
    ['/subjects', '/subjects'],
    ['/plan', '/schedule'],
    ['/notes', '/storage'],
    ['/storage/folder', '/storage'],
    ['/chat', '/chat'],
  ])('highlights only the active section for %s', (path, target) => {
    renderWithProviders(<RouteDock path={path} onNavigate={() => true} />)
    const visible = screen.getAllByRole('link')
    expect(visible).toHaveLength(5)
    expect(visible.filter((link) => link.hasAttribute('aria-current')).map((link) => link.getAttribute('href')))
      .toEqual([target])
  })

  it('does not confuse subscription plans with the study plan', () => {
    renderWithProviders(<RouteDock path="/plans" onNavigate={() => true} />)
    expect(screen.queryByRole('link', { current: 'page' })).toBeNull()
  })

  it('retains storage context when editing a note', () => {
    renderWithProviders(<RouteDock path="/notes/lesson" onNavigate={() => true} />)
    expect(screen.getByRole('link', { name: 'Перейти: Хранилище' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('navigation', { name: 'Быстрые переходы' })).toBeInTheDocument()
  })
})
