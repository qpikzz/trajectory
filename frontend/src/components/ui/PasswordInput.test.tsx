import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { renderWithProviders } from '../../test/render'
import { PasswordInput } from './PasswordInput'

describe('PasswordInput', () => {
  it('toggles password visibility with an accessible button', async () => {
    const user = userEvent.setup()

    renderWithProviders(<PasswordInput label="Пароль" />)

    const input = screen.getByLabelText('Пароль')
    expect(input).toHaveAttribute('type', 'password')

    const showButton = screen.getByRole('button', { name: 'Показать пароль' })
    await user.click(showButton)

    expect(input).toHaveAttribute('type', 'text')
    const hideButton = screen.getByRole('button', { name: 'Скрыть пароль' })
    expect(hideButton).toHaveAttribute('aria-pressed', 'true')

    await user.click(hideButton)
    expect(input).toHaveAttribute('type', 'password')
  })
})
