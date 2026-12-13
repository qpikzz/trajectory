import { fireEvent, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { renderWithProviders } from '../../test/render'
import { SearchDialog } from './SearchDialog'

function Harness() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open search
      </button>
      <SearchDialog
        open={open}
        onClose={() => setOpen(false)}
        onNavigate={() => true}
      />
    </>
  )
}

describe('SearchDialog', () => {
  it('opens as a modal, focuses search and restores focus on Escape', async () => {
    renderWithProviders(<Harness />)

    const trigger = screen.getByRole('button', { name: 'Open search' })
    trigger.focus()
    fireEvent.click(trigger)

    const dialog = await screen.findByRole('dialog', { name: 'Поиск по приложению' })
    expect(screen.getByRole('searchbox', { name: 'Поиск по приложению' })).toHaveFocus()
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(document.body.style.overflow).toBe('hidden')

    fireEvent.keyDown(document, { key: 'Escape' })

    await waitFor(() => {
      expect(dialog).not.toBeInTheDocument()
    })
    expect(trigger).toHaveFocus()
    expect(document.body.style.overflow).not.toBe('hidden')
  })
})
