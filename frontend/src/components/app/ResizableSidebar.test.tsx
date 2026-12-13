import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '../../test/render'
import { ResizableSidebar } from './ResizableSidebar'
import {
  NAV_COLLAPSED_STORAGE_KEY,
  NAV_DEFAULT_WIDTH,
  NAV_KEYBOARD_STEP,
  NAV_RAIL_WIDTH,
  NAV_WIDTH_STORAGE_KEY,
} from './useSidebarResize'

function renderSidebar() {
  renderWithProviders(
    <ResizableSidebar activePath="/" onNavigate={vi.fn(() => true)} />,
  )

  return {
    aside: screen.getByRole('complementary'),
    separator: screen.getByRole('separator', {
      name: 'Изменить ширину навигации',
    }),
  }
}

describe('ResizableSidebar', () => {
  it('resizes with the keyboard and collapses into a fixed rail', () => {
    const { aside, separator } = renderSidebar()

    expect(separator).toHaveAttribute('aria-valuenow', String(NAV_DEFAULT_WIDTH))
    expect(aside).toHaveStyle({ width: `${NAV_DEFAULT_WIDTH}px` })

    fireEvent.keyDown(separator, { key: 'ArrowLeft' })

    expect(separator).toHaveAttribute(
      'aria-valuenow',
      String(NAV_DEFAULT_WIDTH - NAV_KEYBOARD_STEP),
    )
    expect(aside).toHaveStyle({
      width: `${NAV_DEFAULT_WIDTH - NAV_KEYBOARD_STEP}px`,
    })

    fireEvent.keyDown(separator, { key: 'Enter' })

    expect(separator).toHaveAttribute('aria-valuenow', String(NAV_RAIL_WIDTH))
    expect(separator).toHaveAttribute('aria-valuetext', 'Навигация свёрнута')
    expect(aside).toHaveStyle({ width: `${NAV_RAIL_WIDTH}px` })
    expect(window.localStorage.getItem(NAV_COLLAPSED_STORAGE_KEY)).toBe('1')

    fireEvent.keyDown(separator, { key: 'Enter' })

    expect(aside).toHaveStyle({
      width: `${NAV_DEFAULT_WIDTH - NAV_KEYBOARD_STEP}px`,
    })
    expect(window.localStorage.getItem(NAV_COLLAPSED_STORAGE_KEY)).toBe('0')
  })

  it('drags to resize, collapses at the threshold and expands again', () => {
    const { aside, separator } = renderSidebar()

    fireEvent.pointerDown(separator, {
      button: 0,
      clientX: 300,
      pointerId: 1,
    })
    fireEvent.pointerMove(window, { clientX: 340, pointerId: 1 })

    expect(aside).toHaveStyle({ width: `${NAV_DEFAULT_WIDTH + 40}px` })

    fireEvent.pointerMove(window, { clientX: 40, pointerId: 1 })

    expect(aside).toHaveStyle({ width: `${NAV_RAIL_WIDTH}px` })

    fireEvent.pointerMove(window, { clientX: 80, pointerId: 1 })

    expect(aside).toHaveStyle({ width: `${NAV_DEFAULT_WIDTH + 40}px` })

    fireEvent.pointerUp(window, { pointerId: 1 })

    expect(window.localStorage.getItem(NAV_WIDTH_STORAGE_KEY)).toBe(
      String(NAV_DEFAULT_WIDTH + 40),
    )
    expect(window.localStorage.getItem(NAV_COLLAPSED_STORAGE_KEY)).toBe('0')
  })

  it('restores the saved width and expands from the saved rail state', () => {
    window.localStorage.setItem(NAV_WIDTH_STORAGE_KEY, '320')
    window.localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, '1')

    const { aside, separator } = renderSidebar()

    expect(separator).toHaveAttribute('aria-valuenow', String(NAV_RAIL_WIDTH))
    expect(aside).toHaveStyle({ width: `${NAV_RAIL_WIDTH}px` })

    fireEvent.keyDown(separator, { key: 'ArrowRight' })

    expect(aside).toHaveStyle({ width: '320px' })
  })

  it('expands from the rail when a collapsed mode is chosen', () => {
    window.localStorage.setItem(NAV_WIDTH_STORAGE_KEY, '300')
    window.localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, '1')

    const { aside, separator } = renderSidebar()

    expect(aside).toHaveStyle({ width: `${NAV_RAIL_WIDTH}px` })

    fireEvent.click(screen.getByRole('tab', { name: 'Хранилище' }))

    expect(aside).toHaveStyle({ width: '300px' })
    expect(separator).toHaveAttribute('aria-valuenow', '300')
    expect(window.localStorage.getItem(NAV_COLLAPSED_STORAGE_KEY)).toBe('0')
  })
})
