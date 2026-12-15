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

  it('assigns tags and subjects to a file through details', async () => {
    const subjectId = '9d3bb4b8-46c6-4f5f-a6bc-45db4c1a6e2e'
    const patches: Record<string, unknown>[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
      const { pathname } = new URL(input, 'http://localhost')
      if (pathname === '/api/v1/auth/csrf') return Response.json({ csrf_token: 'test-token' })
      if (pathname === '/api/v1/storage/tree') return Response.json({ nodes: [{
        id: folderId, name: 'Physics', kind: 'folder', version: 1, is_system: false,
        tags: [], subject_ids: [],
      }] })
      if (pathname === '/api/v1/storage/quota') return Response.json({
        limit_bytes: 1024, used_bytes: 0, reserved_bytes: 0, upload_allowed: true,
      })
      if (pathname === '/api/v1/notes') return Response.json({ items: [], next_cursor: null })
      if (pathname === '/api/v1/curriculum/subjects') return Response.json({
        subjects: [{ id: subjectId, name: 'Physics', priority_weight: 3 }], next_cursor: null,
      })
      if (pathname === '/api/v1/storage/nodes/' + folderId && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        patches.push(body)
        return Response.json({ id: folderId, name: 'Physics', kind: 'folder', version: 2, is_system: false, tags: body.tags ?? [], subject_ids: body.subject_ids ?? [] })
      }
      return new Response(null, { status: 404 })
    }))

    renderWithProviders(<RouteView />, { initialPath: '/storage', locale: 'en' })
    const main = within(screen.getByRole('main'))
    fireEvent.click(await main.findByText('Physics'))
    fireEvent.click(main.getByRole('button', { name: 'Details' }))
    const dialog = screen.getByRole('dialog', { name: 'Details' })
    const tags = within(dialog).getByRole('textbox', { name: 'Tags' })
    fireEvent.change(tags, { target: { value: 'exam, hard' } })
    fireEvent.blur(tags)
    await waitFor(() => expect(patches[0]?.tags).toEqual(['exam', 'hard']))
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Physics' }))
    await waitFor(() => expect(patches.some((body) => body.subject_ids && (body.subject_ids as string[]).includes(subjectId))).toBe(true))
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

    const editor = await within(main).findByRole('textbox', { name: 'Note content' }, { timeout: 10_000 })
    fireEvent.change(within(main).getByRole('textbox', { name: 'Name' }), { target: { value: 'Energy' } })
    fireEvent.blur(within(main).getByRole('textbox', { name: 'Name' }))
    await waitFor(() => expect(note?.title).toBe('Energy'))
    fireEvent.paste(editor, { clipboardData: { getData: () => 'Energy is conserved.' } })
    await waitFor(() => expect(note?.markdown).toContain('Energy is conserved.'), { timeout: 5000 })
    await within(main).findByText('Saved')
    fireEvent.click(screen.getByRole('button', { name: 'Close tab Energy' }))
    fireEvent.click(await within(main).findByText('Physics'))
    fireEvent.click(within(main).getByRole('button', { name: 'Rename' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Mechanics' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    fireEvent.doubleClick(await within(main).findByText('Mechanics'))
    fireEvent.doubleClick(await within(main).findByText('Energy'))
    expect(await within(main).findByRole('textbox', { name: 'Note content' }, { timeout: 10_000 })).toHaveTextContent('Energy is conserved.')
    fireEvent.click(screen.getByRole('button', { name: 'Close tab Energy' }))
    fireEvent.click(await within(main).findByText('Mechanics'))
    fireEvent.click(within(main).getByRole('button', { name: 'Delete' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await within(main).findByText('This folder is empty')
    expect(folderName).toBe('')
  }, 30_000)

  it('updates the sidebar name immediately after renaming a note', async () => {
    let title = 'Old title'
    const nodeId = '4fce49e5-ea2e-4e4a-9427-46f4947308bf'
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
      const { pathname } = new URL(input, 'http://localhost')
      if (pathname === '/api/v1/auth/csrf') return Response.json({ csrf_token: 'test-token' })
      if (pathname === '/api/v1/storage/tree') return Response.json({ nodes: [{
        id: nodeId, parent_id: null, kind: 'note', note_id: noteId, name: title,
        is_system: false, version: 1,
      }] })
      if (pathname === '/api/v1/notes/' + noteId && init?.method === 'PUT') {
        title = JSON.parse(String(init.body)).title
        return Response.json({ id: noteId, title, markdown: '', etag: '"version-2"' })
      }
      if (pathname === '/api/v1/notes/' + noteId) {
        return Response.json({ id: noteId, title, markdown: '', etag: '"version-1"' })
      }
      return new Response(null, { status: 404 })
    }))

    renderWithProviders(<RouteView />, { initialPath: '/notes/' + noteId, locale: 'en' })
    const input = await screen.findByRole('textbox', { name: 'Name' })
    expect(await screen.findByRole('link', { name: 'Old title' })).toBeVisible()
    fireEvent.change(input, { target: { value: 'New title' } })
    fireEvent.blur(input)
    await waitFor(() => expect(title).toBe('New title'))
    expect(await screen.findByRole('link', { name: 'New title' })).toBeVisible()
  })

  it('renames and deletes a file from the sidebar tree', async () => {
    const documentId = '1e7f73a4-9d53-4a6c-97d4-4f1f5a49b3c2'
    let fileName = 'Report.pdf'
    let deleted = false
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
      const { pathname } = new URL(input, 'http://localhost')
      if (pathname === '/api/v1/auth/csrf') return Response.json({ csrf_token: 'test-token' })
      if (pathname === '/api/v1/storage/tree') return Response.json({ nodes: deleted ? [] : [{
        id: folderId, name: fileName, kind: 'document', document_id: documentId,
        status: 'ready', size_bytes: 12, version: 1, is_system: false,
      }] })
      if (pathname === '/api/v1/storage/quota') return Response.json({
        limit_bytes: 1024, used_bytes: 12, reserved_bytes: 0, upload_allowed: true,
      })
      if (pathname === '/api/v1/notes') return Response.json({ items: [], next_cursor: null })
      if (pathname === '/api/v1/storage/nodes/' + folderId && init?.method === 'PATCH') {
        fileName = JSON.parse(String(init.body)).name
        return Response.json({ id: folderId, name: fileName, kind: 'document', version: 2, is_system: false })
      }
      if (pathname === '/api/v1/storage/nodes/' + folderId && init?.method === 'DELETE') {
        deleted = true
        return Response.json({ deletion_id: 'deletion', status: 'queued' }, { status: 202 })
      }
      return new Response(null, { status: 404 })
    }))

    renderWithProviders(<RouteView />, { initialPath: '/storage', locale: 'en' })
    const sidebar = within(screen.getByRole('complementary'))
    fireEvent.click(await sidebar.findByRole('button', { name: 'Actions for Report.pdf' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Thesis.pdf' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(fileName).toBe('Thesis.pdf'))
    expect(await sidebar.findByRole('link', { name: 'Thesis.pdf' })).toBeVisible()

    fireEvent.click(sidebar.getByRole('button', { name: 'Actions for Thesis.pdf' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(deleted).toBe(true))
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Thesis.pdf' })).not.toBeInTheDocument())
  })

  it('creates an untitled note from the quick action without asking for a name', async () => {
    let created = false
    const bodies: Record<string, unknown>[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
      const { pathname } = new URL(input, 'http://localhost')
      if (pathname === '/api/v1/auth/csrf') return Response.json({ csrf_token: 'test-token' })
      if (pathname === '/api/v1/storage/tree') return Response.json({ nodes: [] })
      if (pathname === '/api/v1/storage/quota') return Response.json({
        limit_bytes: 1024, used_bytes: 0, reserved_bytes: 0, upload_allowed: true,
      })
      if (pathname === '/api/v1/notes' && init?.method === 'POST') {
        bodies.push(JSON.parse(String(init.body)))
        created = true
        return Response.json({ id: noteId, title: 'Untitled', markdown: '', etag: '"version-1"' }, { status: 201 })
      }
      if (pathname === '/api/v1/notes') return Response.json({
        items: created ? [{ id: noteId, title: 'Untitled', parent_id: null, version: 1 }] : [],
        next_cursor: null,
      })
      if (pathname === '/api/v1/notes/' + noteId) {
        return Response.json({ id: noteId, title: 'Untitled', markdown: '', etag: '"version-1"' })
      }
      return new Response(null, { status: 404 })
    }))

    renderWithProviders(<RouteView />, { initialPath: '/storage?new=note', locale: 'en' })
    const main = within(screen.getByRole('main'))
    expect(await main.findByRole('textbox', { name: 'Note content' }, { timeout: 10_000 })).toBeVisible()
    await waitFor(() => expect(bodies[0]?.title).toBe('Untitled'))
    expect(main.getByRole('textbox', { name: 'Name' })).toHaveValue('Untitled')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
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
