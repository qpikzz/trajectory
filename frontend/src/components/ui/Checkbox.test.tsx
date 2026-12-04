import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { renderWithProviders } from '../../test/render'
import { Checkbox } from './Checkbox'

describe('Checkbox', () => {
  it('toggles from the keyboard and keeps the label association', async () => {
    const user = userEvent.setup()

    renderWithProviders(<Checkbox label="Запомнить меня" />)

    const checkbox = screen.getByRole('checkbox', { name: 'Запомнить меня' })
    expect(checkbox).not.toBeChecked()

    await user.tab()
    expect(checkbox).toHaveFocus()

    await user.keyboard(' ')
    expect(checkbox).toBeChecked()
  })
})
