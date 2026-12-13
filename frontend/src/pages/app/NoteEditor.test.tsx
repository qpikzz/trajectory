import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearCsrfToken } from '../../auth/api'
import { RouteView } from '../../app/RouteView'
import { renderWithProviders } from '../../test/render'

const noteId = 'c0d0a1a1-3474-455a-a716-4952e07f9cef'
const otherId = '580f175d-200b-4eff-a3c1-a6d87fc19e90'

interface RecordedCall {
  path: string
  method: string
  ifMatch: string | null
  body: unknown
}

afterEach(() => {
  clearCsrfToken()
  vi.unstubAllGlobals()
  window.sessionStorage.clear()
})

// ProseMirror asks for client rects while scrolling a command result; jsdom has no layout.
if (!('getClientRects' in Node.prototype)) {
  Object.defineProperty(Node.prototype, 'getClientRects', {
    configurable: true,
    value: () => [],
  })
}
if (!('getBoundingClientRect' in Node.prototype)) {
  Object.defineProperty(Node.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0,
      toJSON: () => ({}),
    }),
  })
}
if (!('getClientRects' in Range.prototype)) {
  Object.defineProperty(Range.prototype, 'getClientRects', {
    configurable: true,
    value: () => [],
  })
}
if (!('getBoundingClientRect' in Range.prototype)) {
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0,
      toJSON: () => ({}),
    }),
  })
}

function mockNotes() {
  const calls: RecordedCall[] = []
  let note = {
    id: noteId,
    title: 'Lecture notes',
    markdown: 'Body with [[Target]] and [[Missing]]',
    etag: '"v1"',
    version: 1,
    updated_at: '2026-12-13T10:00:00Z',
    links: [],
  }

  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://localhost')
    const method = init?.method ?? 'GET'
    const headers = new Headers(init?.headers)
    calls.push({
      path: url.pathname + url.search,
      method,
      ifMatch: headers.get('If-Match'),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    })
    if (url.pathname === '/api/v1/auth/csrf') return Response.json({ csrf_token: 'test-token' })
    if (url.pathname === '/api/v1/storage/tree') return Response.json({ nodes: [] })
    if (url.pathname === `/api/v1/notes/${noteId}/backlinks`) {
      return Response.json({ links: [{ source_note_id: otherId, title: 'Source note', target_type: 'note' }] })
    }
    if (url.pathname === `/api/v1/notes/${noteId}/versions`) {
      return Response.json({
        items: [
          { version: 2, editor: 'user', created_at: '2026-12-13T11:00:00Z', etag: '"v2"' },
          { version: 1, editor: 'user', created_at: '2026-12-13T10:00:00Z', etag: '"v1"' },
        ],
      })
    }
    if (url.pathname === `/api/v1/notes/${noteId}/links/resolve`) {
      return Response.json({
        entries: [
          { syntax: '[[Target]]', target_id: otherId, target_type: 'note', status: 'ok' },
          { syntax: '[[Missing]]', target_id: null, target_type: 'note', status: 'broken' },
        ],
      })
    }
    if (url.pathname === `/api/v1/notes/${noteId}/versions/2/restore`) {
      note = { ...note, version: 3, etag: '"v3"' }
      return Response.json(note)
    }
    if (url.pathname === '/api/v1/notes/search') {
      return Response.json({
        items: [{ id: otherId, title: 'Target', snippet: 'Target snippet', version: 1, updated_at: note.updated_at }],
      })
    }
    if (url.pathname === `/api/v1/notes/${noteId}` && method === 'PUT') {
      const patch = JSON.parse(String(init?.body))
      note = { ...note, ...patch, version: note.version + 1, etag: `"v${note.version + 1}"` }
      return Response.json(note)
    }
    if (url.pathname === `/api/v1/notes/${noteId}`) return Response.json(note)
    if (url.pathname === `/api/v1/notes/${otherId}`) {
      return Response.json({
        id: otherId,
        title: 'Target note',
        markdown: 'Other body',
        etag: '"o1"',
        version: 1,
        updated_at: '2026-12-13T12:00:00Z',
        links: [],
      })
    }
    return new Response(null, { status: 404 })
  })

  vi.stubGlobal('fetch', fetchMock)
  return calls
}

describe('note editor', () => {
  it('exposes the full formatting toolbar and validates link schemes', async () => {
    mockNotes()
    renderWithProviders(<RouteView />, { initialPath: '/notes/' + noteId, locale: 'en' })

    const editor = await screen.findByRole('textbox', { name: 'Note content' }, { timeout: 10_000 })
    const labels = [
      'Heading 1', 'Heading 2', 'Heading 3',
      'Bold', 'Italic', 'Strikethrough',
      'Inline code', 'Code block', 'Quote',
      'Bulleted list', 'Numbered list',
    ]
    for (const label of labels) {
      const button = screen.getByRole('button', { name: new RegExp(label) })
      expect(button).toBeEnabled()
      fireEvent.click(button)
    }

    fireEvent.click(screen.getByRole('button', { name: 'Link' }))
    const dialog = await screen.findByRole('dialog', { name: 'Insert link' })
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Link address' }), {
      target: { value: 'javascript:alert(1)' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Insert' }))
    expect(await within(dialog).findByText(/Only https/i)).toBeVisible()
    expect(editor).toBeVisible()
  }, 40_000)

  it('saves the editable title with If-Match, resolves wiki links and opens backlinks', async () => {
    const calls = mockNotes()
    renderWithProviders(<RouteView />, { initialPath: '/notes/' + noteId, locale: 'en' })

    const title = await screen.findByRole('textbox', { name: 'Note title' }, { timeout: 10_000 })
    expect(title).toHaveValue('Lecture notes')
    expect(title).toHaveAttribute('maxlength', '200')

    await waitFor(() => {
      const resolve = calls.find((call) => call.path === `/api/v1/notes/${noteId}/links/resolve`)
      expect(resolve?.body).toEqual({
        references: [
          { syntax: '[[Target]]', query: 'Target' },
          { syntax: '[[Missing]]', query: 'Missing' },
        ],
      })
    }, { timeout: 4000 })

    await waitFor(() => {
      expect(document.querySelector('.wiki-link')).toBeTruthy()
      expect(document.querySelector('[data-wiki-status="ok"]')).toBeTruthy()
      expect(document.querySelector('.wiki-link-broken')).toBeTruthy()
      expect(document.querySelector('.wiki-link-broken-mark')).toBeTruthy()
    }, { timeout: 5000 })

    const treeRequests = () => calls.filter((call) => call.path === '/api/v1/storage/tree').length
    const treeBefore = treeRequests()
    const backlinkRequests = () => calls.filter((call) => call.path === `/api/v1/notes/${noteId}/backlinks`).length
    const backlinksBefore = backlinkRequests()

    fireEvent.change(title, { target: { value: 'Renamed note' } })
    fireEvent.blur(title)

    await waitFor(() => {
      const save = calls.find((call) => call.method === 'PUT' && call.path === `/api/v1/notes/${noteId}`)
      expect(save?.ifMatch).toBe('"v1"')
      expect(save?.body).toEqual({ title: 'Renamed note' })
    }, { timeout: 4000 })

    expect(await screen.findByRole('button', { name: 'Renamed note' }, { timeout: 4000 })).toBeVisible()
    await waitFor(() => expect(treeRequests()).toBeGreaterThan(treeBefore), { timeout: 4000 })

    const backlinks = screen.getByRole('region', { name: 'Backlinks' })
    fireEvent.click(within(backlinks).getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(backlinkRequests()).toBeGreaterThan(backlinksBefore), { timeout: 4000 })

    fireEvent.click(await screen.findByRole('button', { name: 'Source note' }, { timeout: 4000 }))
    await waitFor(() => {
      expect(calls.some((call) => call.path === `/api/v1/notes/${otherId}`)).toBe(true)
    }, { timeout: 4000 })
    expect(await screen.findByRole('button', { name: 'Target note' }, { timeout: 10_000 })).toBeVisible()
  }, 40_000)

  it('opens a resolved wiki link in a note tab', async () => {
    const calls = mockNotes()
    renderWithProviders(<RouteView />, { initialPath: '/notes/' + noteId, locale: 'en' })

    await screen.findByRole('textbox', { name: 'Note content' }, { timeout: 10_000 })
    await waitFor(() => {
      expect(document.querySelector('[data-wiki-link="[[Target]]"]')?.getAttribute('data-wiki-status')).toBe('ok')
    }, { timeout: 5000 })

    fireEvent.click(document.querySelector('[data-wiki-link="[[Target]]"]') as HTMLElement)
    await waitFor(() => {
      expect(calls.some((call) => call.path === `/api/v1/notes/${otherId}`)).toBe(true)
    }, { timeout: 4000 })
    expect(await screen.findByRole('button', { name: 'Target note' }, { timeout: 10_000 })).toBeVisible()
  }, 40_000)

  it('refreshes stored links after a broken target is created later', async () => {
    const calls = mockNotes()
    renderWithProviders(<RouteView />, { initialPath: '/notes/' + noteId, locale: 'en' })

    await screen.findByRole('textbox', { name: 'Note content' }, { timeout: 10_000 })
    await screen.findByText(/Some links are broken/, {}, { timeout: 5000 })
    fireEvent.click(screen.getByRole('button', { name: 'Refresh links' }))

    await waitFor(() => {
      const save = calls.find((call) => call.method === 'PUT' && call.path === `/api/v1/notes/${noteId}`)
      expect(save?.ifMatch).toBe('"v1"')
      expect(save?.body).toEqual({ markdown: 'Body with [[Target]] and [[Missing]]' })
    }, { timeout: 4000 })
  }, 40_000)

  it('restores a previous version after confirmation using the current ETag', async () => {
    const calls = mockNotes()
    renderWithProviders(<RouteView />, { initialPath: '/notes/' + noteId, locale: 'en' })

    await screen.findByRole('textbox', { name: 'Note title' }, { timeout: 10_000 })
    expect(await screen.findByText('Version 1', {}, { timeout: 4000 })).toBeVisible()
    expect(await screen.findByText('Current')).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    const dialog = await screen.findByRole('dialog', { name: 'Restore this version?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore' }))

    await waitFor(() => {
      const restore = calls.find((call) => call.method === 'POST'
        && call.path === `/api/v1/notes/${noteId}/versions/2/restore`)
      expect(restore?.ifMatch).toBe('"v1"')
    }, { timeout: 4000 })

    await waitFor(() => {
      expect(calls.filter((call) => call.method === 'GET' && call.path === `/api/v1/notes/${noteId}`)).toHaveLength(2)
    }, { timeout: 4000 })
  }, 40_000)

  it('searches notes from the mobile drawer and opens the result', async () => {
    const calls = mockNotes()
    renderWithProviders(<RouteView />, { initialPath: '/notes/' + noteId, locale: 'en' })

    await screen.findByRole('textbox', { name: 'Note title' }, { timeout: 10_000 })
    fireEvent.click(screen.getByRole('button', { name: 'Open the note list' }))
    const search = await screen.findByRole('searchbox', { name: 'Search notes' })
    fireEvent.change(search, { target: { value: 'Ta' } })

    const result = await screen.findByRole('button', { name: /Target/ }, { timeout: 4000 })
    expect(calls.some((call) => call.path.startsWith('/api/v1/notes/search?q=Ta'))).toBe(true)
    fireEvent.click(result)

    expect(await screen.findByRole('button', { name: 'Target note' }, { timeout: 10_000 })).toBeVisible()
  }, 40_000)
})
