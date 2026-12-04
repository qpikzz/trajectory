import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { renderWithProviders } from '../../test/render'
import { Button } from './Button'
import { Modal } from './Modal'

function ModalHarness() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button onClick={() => setOpen(true)}>Открыть окно</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Подтверждение"
        footer={<Button onClick={() => setOpen(false)}>Продолжить</Button>}
      >
        Проверьте действие.
      </Modal>
    </>
  )
}

describe('Modal', () => {
  it('moves focus inside, closes on Escape and restores focus', async () => {
    const user = userEvent.setup()

    renderWithProviders(<ModalHarness />)

    const trigger = screen.getByRole('button', { name: 'Открыть окно' })
    await user.click(trigger)

    const dialog = screen.getByRole('dialog', { name: 'Подтверждение' })
    expect(dialog).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Закрыть' })).toHaveFocus()

    await user.keyboard('{Escape}')

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })
})
