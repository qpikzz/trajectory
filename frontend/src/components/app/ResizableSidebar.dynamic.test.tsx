import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '../../test/render'
import { ResizableSidebar } from './ResizableSidebar'
import { measureSidebarFitWidth } from './sidebar-metrics'
import { NAV_DEFAULT_WIDTH, NAV_RAIL_WIDTH } from './useSidebarResize'

vi.mock('./sidebar-metrics', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./sidebar-metrics')>()
  return {
    ...actual,
    measureSidebarFitWidth: vi.fn(() => 0),
  }
})

const fitWidth = vi.mocked(measureSidebarFitWidth)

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

function dragFrom(separator: HTMLElement, clientX: number) {
  fireEvent.pointerDown(separator, {
    button: 0,
    clientX: 1000,
    pointerId: 2,
  })
  fireEvent.pointerMove(window, { clientX, pointerId: 2 })
  fireEvent.pointerUp(window, { pointerId: 2 })
}

describe('ResizableSidebar content-aware collapsing', () => {
  it('keeps the panel expanded until the measured text does not fit', () => {
    fitWidth.mockReturnValue(160)
    const { aside, separator } = renderSidebar()

    dragFrom(separator, 1000 - NAV_DEFAULT_WIDTH + 170)

    expect(aside).toHaveStyle({ width: '170px' })

    dragFrom(separator, 1000 - NAV_DEFAULT_WIDTH + 150)

    expect(aside).toHaveStyle({ width: `${NAV_RAIL_WIDTH}px` })
  })

  it('expands back to the last valid width without sticking to the rail', () => {
    fitWidth.mockReturnValue(160)
    const { aside, separator } = renderSidebar()

    dragFrom(separator, 1000 - NAV_DEFAULT_WIDTH + 150)

    expect(aside).toHaveStyle({ width: `${NAV_RAIL_WIDTH}px` })

    fireEvent.pointerDown(separator, {
      button: 0,
      clientX: 1000,
      pointerId: 3,
    })
    fireEvent.pointerMove(window, { clientX: 1030, pointerId: 3 })
    fireEvent.pointerUp(window, { pointerId: 3 })

    expect(aside).toHaveStyle({ width: `${NAV_DEFAULT_WIDTH}px` })
  })

  it('grows the panel when the measured labels need more room', () => {
    fitWidth.mockReturnValue(280)
    const { aside } = renderSidebar()

    expect(aside).toHaveStyle({ width: '280px' })
  })
})
