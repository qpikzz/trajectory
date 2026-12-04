import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '../../test/render'
import { Chip } from './Chip'

describe('Chip', () => {
  it('activates from the keyboard and exposes the pressed state', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()

    renderWithProviders(
      <Chip selected onClick={onClick}>
        Биология
      </Chip>,
    )

    const chip = screen.getByRole('button', { name: 'Биология' })
    expect(chip).toHaveAttribute('aria-pressed', 'true')

    await user.tab()
    expect(chip).toHaveFocus()

    await user.keyboard(' ')
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})
