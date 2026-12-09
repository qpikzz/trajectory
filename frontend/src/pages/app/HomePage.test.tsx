import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { RouteView } from '../../app/RouteView'
import { renderWithProviders } from '../../test/render'
import { DashboardCard, HomePage } from './HomePage'

describe('HomePage', () => {
  it('renders the greeting, token balance and three dashboard cards', () => {
    const { container } = renderWithProviders(<RouteView />, {
      initialPath: '/',
    })

    expect(
      screen.getByRole('heading', { name: 'С возвращением, Student' }),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('Монеты')).toBeInTheDocument()
    expect(
      screen.getByRole('progressbar', { name: 'Остаток токенов' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'План', level: 2 }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Баланс', level: 2 }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Навыки', level: 2 }),
    ).toBeInTheDocument()
    expect(container.querySelector('.dashboard-intro')).not.toBeNull()
    expect(container.querySelectorAll('.glass')).toHaveLength(3)
  })

  it('navigates to a card destination', async () => {
    renderWithProviders(<RouteView />, { initialPath: '/' })

    fireEvent.click(screen.getByRole('button', { name: 'Открыть предметы' }))

    expect(
      await screen.findByRole('heading', { name: 'Предметы' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Предметы' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
  })

  it('runs the intro animation only once per session', () => {
    const first = renderWithProviders(<HomePage />)

    expect(first.container.querySelector('.dashboard-intro')).not.toBeNull()
    first.unmount()

    const second = renderWithProviders(<HomePage />)

    expect(second.container.querySelector('.dashboard-intro')).toBeNull()
  })

  it('renders loading and error card states', () => {
    const onAction = vi.fn()
    const { unmount } = renderWithProviders(
      <DashboardCard
        titleKey="dashboard.plan"
        descriptionKey="dashboard.planDescription"
        actionKey="dashboard.openPlan"
        onAction={onAction}
        illustration={null}
        state="loading"
      />,
    )

    expect(
      screen.getByRole('status', { name: 'Загрузка карточки' }),
    ).toBeInTheDocument()
    unmount()

    renderWithProviders(
      <DashboardCard
        titleKey="dashboard.plan"
        descriptionKey="dashboard.planDescription"
        actionKey="dashboard.openPlan"
        onAction={onAction}
        illustration={null}
        state="error"
      />,
    )

    expect(
      screen.getByRole('heading', { name: 'Не удалось загрузить' }),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(onAction).toHaveBeenCalledTimes(1)
  })
})
