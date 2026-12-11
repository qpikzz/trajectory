import { fireEvent, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '../../test/render'
import { StorageTree } from './StorageTree'

function node(id: string, name: string) {
  return {
    id: `storage-${id}`,
    note_id: id,
    kind: 'note' as const,
    name,
    name_key: null,
    status: null,
    size_bytes: 0,
    version: 1,
    is_system: false,
  }
}

function Harness() {
  const [refreshKey, setRefreshKey] = useState(0)

  return (
    <>
      <button type="button" onClick={() => setRefreshKey((value) => value + 1)}>
        Refresh
      </button>
      <StorageTree
        activePath="/"
        onNavigate={() => true}
        refreshKey={refreshKey}
      />
    </>
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('StorageTree', () => {
  it('reloads the file list when the storage revision changes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn()
        .mockResolvedValueOnce(Response.json({ nodes: [node('note-1', 'Старая заметка')] }))
        .mockResolvedValueOnce(Response.json({ nodes: [node('note-2', 'Новая заметка')] })),
    )

    renderWithProviders(<Harness />)

    expect(await screen.findByText('Старая заметка')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))

    expect(await screen.findByRole('link', { name: 'Новая заметка' })).toHaveAttribute('href', '/notes/note-2')
    await waitFor(() => {
      expect(screen.queryByText('Старая заметка')).toBeNull()
    })
  })
})
