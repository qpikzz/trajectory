import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '../../test/render'
import { Button } from './Button'

describe('Button', () => {
  it('focuses with Tab and activates with Enter', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()

    renderWithProviders(<Button onClick={onClick}>Сохранить</Button>)

    const button = screen.getByRole('button', { name: 'Сохранить' })
    await user.tab()

    expect(button).toHaveFocus()
    await user.keyboard('{Enter}')

    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('is disabled and busy while loading', () => {
    renderWithProviders(<Button loading>Сохранить</Button>)

    const button = screen.getByRole('button', { name: /Загрузка/ })

    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
  })
})
