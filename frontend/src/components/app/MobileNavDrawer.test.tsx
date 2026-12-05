import { fireEvent, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { renderWithProviders } from '../../test/render'
import { MobileNavDrawer } from './MobileNavDrawer'

function Harness() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <MobileNavDrawer open={open} onClose={() => setOpen(false)}>
        <a href="/chat">Chat</a>
        <button type="button">Last</button>
      </MobileNavDrawer>
    </>
  )
}

describe('MobileNavDrawer', () => {
  it('traps focus, closes with Escape and restores the trigger focus', async () => {
    renderWithProviders(<Harness />)

    const trigger = screen.getByRole('button', { name: 'Open' })
    trigger.focus()
    fireEvent.click(trigger)

    const dialog = await screen.findByRole('dialog', {
      name: 'Боковая навигация',
    })
    const closeButton = screen.getByRole('button', {
      name: 'Закрыть навигацию',
    })
    expect(closeButton).toHaveFocus()
    expect(document.body.style.overflow).toBe('hidden')

    fireEvent.keyDown(document, { key: 'Tab' })
    expect(closeButton).toHaveFocus()

    const last = screen.getByRole('button', { name: 'Last' })
    last.focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(closeButton).toHaveFocus()

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(last).toHaveFocus()

    fireEvent.keyDown(document, { key: 'Escape' })

    await waitFor(() => {
      expect(dialog).not.toBeInTheDocument()
    })
    expect(trigger).toHaveFocus()
    expect(document.body.style.overflow).not.toBe('hidden')
  })
})
