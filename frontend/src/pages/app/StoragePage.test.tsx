import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '../../test/render'
import { clearCsrfToken } from '../../auth/api'
import { RouteView } from '../../app/RouteView'

const noteId = 'c0d0a1a1-3474-455a-a716-4952e07f9cef'
const folderId = '580f175d-200b-4eff-a3c1-a6d87fc19e90'

afterEach(() => {
  clearCsrfToken()
  vi.unstubAllGlobals()
  window.sessionStorage.clear()
})

describe('storage and notes', () => {
  it('polls a pending document by ID and refreshes quota after processing', async () => {
    const calls: string[] = []
    const documentPath = `/api/v1/storage/documents/${noteId}`
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const { pathname } = new URL(input, 'http://localhost')
      calls.push(pathname)
      if (pathname === '/api/v1/storage/tree') return Response.json({ nodes: [{
        id: folderId, document_id: noteId, name: 'Report.md', kind: 'document',
        status: 'uploaded', size_bytes: 12, version: 1, is_system: false,
      }] })
      if (pathname === '/api/v1/storage/quota') return Response.json({
        plan: 'free', limit_bytes: 1024, used_bytes: 12, reserved_bytes: 0, upload_allowed: true,
      })
      if (pathname === '/api/v1/notes') return Response.json({ items: [], next_cursor: null })
      if (pathname === documentPath) return Response.json({ status: 'ready' })
      return new Response(null, { status: 404 })
    }))

    renderWithProviders(<RouteView />, { initialPath: '/storage', locale: 'en' })
    const main = within(screen.getByRole('main'))
    await main.findByText('Report.md')
    const initialTreeRequests = calls.filter((path) => path === '/api/v1/storage/tree').length
    await waitFor(() => expect(calls.filter((path) => path === '/api/v1/storage/quota')).toHaveLength(2), { timeout: 3500 })
    expect(calls.filter((path) => path === documentPath)).toHaveLength(1)
    expect(calls.filter((path) => path === '/api/v1/storage/tree')).toHaveLength(initialTreeRequests)
  })

  it('creates a folder and a note, saves through Milkdown, then reopens the saved note', async () => {
    let folderName = ''
    let note: { id: string; title: string; markdown: string; etag: string } | undefined
    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, 'http://localhost')
      const method = init?.method ?? 'GET'
      if (url.pathname === '/api/v1/auth/csrf') return Response.json({ csrf_token: 'test-token' })
      if (url.pathname === '/api/v1/storage/quota') {
        return Response.json({ limit_bytes: 104857600, used_bytes: 0, reserved_bytes: 0, upload_allowed: true })
      }
      if (url.pathname === '/api/v1/storage/tree') {
        return Response.json({ nodes: folderName && !url.searchParams.has('parent_id') ? [{
          id: folderId, name: folderName, kind: 'folder', is_system: false, version: 1,
        }] : [] })
      }
      if (url.pathname === '/api/v1/storage/nodes' && method === 'POST') {
        folderName = JSON.parse(String(init?.body)).name
        return Response.json({ id: folderId }, { status: 201 })
      }
      if (url.pathname === '/api/v1/storage/nodes/' + folderId) {
        if (method === 'PATCH') {
          const payload = JSON.parse(String(init?.body))
          expect(payload.version).toBe(1)
          folderName = payload.name
        }
        if (method === 'DELETE') {
          folderName = ''
          note = undefined
        }
        return Response.json({ id: folderId })
      }
      if (url.pathname === '/api/v1/notes' && method === 'GET') {
        return Response.json({ items: note && url.searchParams.get('parent_id') === folderId ? [note] : [], next_cursor: null })
      }
      if (url.pathname === '/api/v1/notes' && method === 'POST') {
        const { title, markdown, parent_id } = JSON.parse(String(init?.body))
        expect(parent_id).toBe(folderId)
        note = { id: noteId, title, markdown, etag: '"version-1"' }
        return Response.json(note, { status: 201 })
      }
      if (url.pathname === '/api/v1/notes/' + noteId && note) {
        if (method === 'PUT') {
          expect(new Headers(init?.headers).get('If-Match')).toBe(note.etag)
          expect(new Headers(init?.headers).get('X-CSRF-Token')).toBe('test-token')
          const patch = JSON.parse(String(init?.body))
          note = { ...note, ...patch, etag: '"version-2"' }
        }
        return Response.json(note)
      }
      return new Response(null, { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<RouteView />, { initialPath: '/storage', locale: 'en' })
    const main = screen.getByRole('main')

    await within(main).findByText('This folder is empty')
    fireEvent.click(within(main).getByRole('button', { name: 'New folder' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Physics' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    fireEvent.doubleClick(await within(main).findByText('Physics'))
    await within(main).findByText('This folder is empty')
    fireEvent.click(within(main).getByRole('button', { name: 'New note' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Lecture notes' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    const editor = await within(main).findByRole('textbox', { name: 'Note content' }, { timeout: 10_000 })
    fireEvent.paste(editor, { clipboardData: { getData: () => 'Energy is conserved.' } })
    await waitFor(() => expect(note?.markdown).toContain('Energy is conserved.'), { timeout: 5000 })
    await within(main).findByText('Saved')
    fireEvent.click(screen.getByRole('button', { name: 'Close tab Lecture notes' }))
    fireEvent.click(await within(main).findByText('Physics'))
    fireEvent.click(within(main).getByRole('button', { name: 'Rename' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Mechanics' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    fireEvent.doubleClick(await within(main).findByText('Mechanics'))
    fireEvent.doubleClick(await within(main).findByText('Lecture notes'))
    expect(await within(main).findByRole('textbox', { name: 'Note content' }, { timeout: 10_000 })).toHaveTextContent('Energy is conserved.')
    fireEvent.click(screen.getByRole('button', { name: 'Close tab Lecture notes' }))
    fireEvent.click(await within(main).findByText('Mechanics'))
    fireEvent.click(within(main).getByRole('button', { name: 'Delete' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await within(main).findByText('This folder is empty')
    expect(folderName).toBe('')
  }, 30_000)

  it('keeps the in-memory draft when the server refuses a stale save', async () => {
    const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === '/api/v1/auth/csrf') return Response.json({ csrf_token: 'test-token' })
      if (init?.method === 'PUT') {
        return Response.json({ error: { code: 'NOTE_VERSION_CONFLICT' } }, { status: 409 })
      }
      return Response.json({ id: noteId, title: 'Lecture notes', markdown: '', etag: '"version-1"' })
    })
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<RouteView />, { initialPath: '/notes/' + noteId, locale: 'en' })
    const editor = await screen.findByRole('textbox', { name: 'Note content' }, { timeout: 10_000 })
    fireEvent.paste(editor, { clipboardData: { getData: () => 'An unsaved draft.' } })
    await screen.findByText(/The server version changed/, {}, { timeout: 5000 })
    expect(editor).toHaveTextContent('An unsaved draft.')
    expect(screen.getByRole('button', { name: 'Copy draft' })).toBeVisible()
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1)
  }, 30_000)
})
