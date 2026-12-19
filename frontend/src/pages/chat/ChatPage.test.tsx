import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RouteView } from '../../app/RouteView'
import { clearCsrfToken } from '../../auth/api'
import { renderWithProviders } from '../../test/render'

const mentorId = 'd3c1b0b1-3474-455a-a716-4952e07f9cef'
const customId = '8f5a2f04-4779-4aa7-9b40-9a36a08f5f6e'
const subjectId = '6b0e0f55-2f2d-4d6d-9f43-6f3f0c2f0d1a'

afterEach(() => {
  clearCsrfToken()
  vi.unstubAllGlobals()
  window.sessionStorage.clear()
})

function streamResponse(chunks: string[]) {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

function emptyHistory() {
  return Response.json({ messages: [], has_more: false })
}

const usage = {
  plan: 'free',
  reset_at: '2026-12-09T00:00:00Z',
  tokens_used: 500,
  tokens_limit: 1000,
  tokens_remaining: 500,
}

describe('chat page', () => {
  it('renders history safely, sends a message and shows the token budget', async () => {
    let remaining = 500
    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, 'http://localhost')
      const method = init?.method ?? 'GET'
      if (url.pathname === '/api/v1/auth/csrf') {
        return Response.json({ csrf_token: 'test-token' })
      }
      if (url.pathname === '/api/v1/chats') {
        return Response.json({
          mentor_chat: { id: mentorId, name_key: 'chat.mentor.name' },
          chats: [],
        })
      }
      if (url.pathname === `/api/v1/chats/${mentorId}/messages` && method === 'GET') {
        return Response.json({
          messages: [{
            id: 'm1',
            role: 'assistant',
            content: '**Plan** [safe](https://example.com) [bad](javascript:alert)\n\n<script>alert(1)</script>',
            created_at: '2026-12-08T10:00:00Z',
          }],
          has_more: false,
        })
      }
      if (url.pathname === '/api/v1/llm/usage') {
        return Response.json({ ...usage, tokens_remaining: remaining, tokens_used: 1000 - remaining })
      }
      if (url.pathname === `/api/v1/chats/${mentorId}/messages` && method === 'POST') {
        expect(new Headers(init?.headers).get('X-CSRF-Token')).toBe('test-token')
        expect(JSON.parse(String(init?.body))).toEqual({ content: 'How do I start?' })
        remaining = 430
        return Response.json({
          user_message: {
            id: 'm2',
            role: 'user',
            content: 'How do I start?',
            created_at: '2026-12-08T10:01:00Z',
          },
          assistant_message: {
            id: 'm3',
            role: 'assistant',
            content: '**Start** with one topic.',
            created_at: '2026-12-08T10:01:01Z',
          },
        })
      }
      return new Response(null, { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<RouteView />, { initialPath: '/chat', locale: 'en' })

    expect(await screen.findByText('safe')).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Chats' })).toBeVisible()
    expect(document.querySelector('script')).toBeNull()
    expect(screen.getByText('bad').closest('a')).toBeNull()
    expect(screen.getByText('safe').closest('a')).toHaveAttribute(
      'href',
      'https://example.com/',
    )
    expect(await screen.findByText('500 of 1,000 left')).toBeVisible()

    fireEvent.change(screen.getByRole('textbox', { name: 'Message to the mentor' }), {
      target: { value: 'How do I start?' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    expect(await screen.findByText('Start')).toBeVisible()
    expect(await screen.findByText('430 of 1,000 left')).toBeVisible()
    await waitFor(() => {
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
    })
  }, 20_000)

  it('shows a limit banner and restores the draft when the daily limit is exhausted', async () => {
    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, 'http://localhost')
      const method = init?.method ?? 'GET'
      if (url.pathname === '/api/v1/auth/csrf') {
        return Response.json({ csrf_token: 'test-token' })
      }
      if (url.pathname === '/api/v1/chats') {
        return Response.json({
          mentor_chat: { id: mentorId, name_key: 'chat.mentor.name' },
          chats: [],
        })
      }
      if (url.pathname === `/api/v1/chats/${mentorId}/messages` && method === 'GET') {
        return emptyHistory()
      }
      if (url.pathname === `/api/v1/chats/${mentorId}/messages` && method === 'POST') {
        return Response.json(
          { error: { code: 'LLM_LIMIT_EXCEEDED' } },
          { status: 429, headers: { 'Retry-After': '60' } },
        )
      }
      return new Response(null, { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<RouteView />, { initialPath: '/chat', locale: 'en' })

    const input = await screen.findByRole('textbox', { name: 'Message to the mentor' })
    fireEvent.change(input, { target: { value: 'One more question' } })
    const send = screen.getByRole('button', { name: 'Send' })
    await waitFor(() => expect(send).toBeEnabled())
    fireEvent.click(send)

    expect(await screen.findByText('Limit reached')).toBeVisible()
    expect(screen.getByText(/The limit resets/)).toBeVisible()
    expect(input).toHaveValue('One more question')
  }, 20_000)

  it('streams agent actions, accepts, rolls back and rejects with confirmations', async () => {
    let messagePosts = 0
    const actions: Record<string, Record<string, unknown>> = {
      a1: {
        id: 'a1',
        tool: 'create_note',
        status: 'proposed',
        tainted: true,
        before: null,
        after: { title: 'Plan' },
        confirmation_required: true,
        rollback_available: false,
      },
      a2: {
        id: 'a2',
        tool: 'update_note',
        status: 'proposed',
        tainted: false,
        before: { title: 'Old' },
        after: { title: 'New' },
        confirmation_required: true,
        rollback_available: false,
      },
    }

    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, 'http://localhost')
      const method = init?.method ?? 'GET'
      if (url.pathname === '/api/v1/auth/csrf') {
        return Response.json({ csrf_token: 'test-token' })
      }
      if (url.pathname === '/api/v1/chats') {
        return Response.json({
          mentor_chat: { id: mentorId, name_key: 'chat.mentor.name' },
          chats: [{
            id: customId,
            name: 'Algebra',
            template_id: 'math',
            status: 'active',
            message_count: 0,
          }],
        })
      }
      if (url.pathname.endsWith('/messages') && method === 'GET') {
        return emptyHistory()
      }
      if (url.pathname === '/api/v1/llm/usage') return Response.json(usage)
      if (url.pathname === `/api/v1/chats/${customId}/messages` && method === 'POST') {
        messagePosts += 1
        const action = messagePosts === 1 ? actions.a1 : actions.a2
        const text = messagePosts === 1 ? 'Created note.' : 'Updated note.'
        return streamResponse([
          `data: ${JSON.stringify({ type: 'delta', text })}\n\n`,
          `data: ${JSON.stringify({
            type: 'done',
            message_id: `assistant-${messagePosts}`,
            agent_action: action,
          })}\n\n`,
        ])
      }
      if (url.pathname.endsWith('/confirm') && method === 'POST') {
        const id = url.pathname.includes('/a1/') ? 'a1' : 'a2'
        const decision = JSON.parse(String(init?.body)).decision
        const status = decision === 'reject' ? 'rejected' : 'applied'
        return Response.json({
          ...actions[id],
          status,
          confirmation_required: false,
          rollback_available: status === 'applied',
        })
      }
      if (url.pathname.endsWith('/rollback') && method === 'POST') {
        return Response.json({
          ...actions.a1,
          status: 'rolled_back',
          confirmation_required: false,
          rollback_available: false,
        })
      }
      return new Response(null, { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<RouteView />, {
      initialPath: `/chat?chat=${customId}`,
      locale: 'en',
    })

    const input = await screen.findByRole('textbox', { name: 'Message to the mentor' })
    fireEvent.change(input, { target: { value: 'Create a note' } })
    const send = screen.getByRole('button', { name: 'Send' })
    await waitFor(() => expect(send).toBeEnabled())
    fireEvent.click(send)

    const card = await screen.findByRole('region', {
      name: 'Mentor action: create a note',
    })
    expect(within(card).getByText(/untrusted source/)).toBeVisible()
    expect(within(card).getByText('Plan')).toBeVisible()
    expect(within(card).getByRole('button', { name: 'Reject' })).toBeVisible()

    fireEvent.click(within(card).getByRole('button', { name: 'Accept' }))
    expect(await within(card).findByText('Applied')).toBeVisible()

    fireEvent.click(within(card).getByRole('button', { name: 'Roll back' }))
    expect(await within(card).findByText('Rolled back')).toBeVisible()

    fireEvent.change(input, { target: { value: 'Update the note' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    const second = await screen.findByRole('region', {
      name: 'Mentor action: update a note',
    })
    fireEvent.click(within(second).getByRole('button', { name: 'Reject' }))
    expect(await within(second).findByText('Rejected')).toBeVisible()

    expect(fetchMock.mock.calls.some(([input]) =>
      String(input).includes(`/chats/${customId}/agent-actions/a1/confirm`))).toBe(true)
    expect(fetchMock.mock.calls.some(([input]) =>
      String(input).includes(`/chats/${customId}/agent-actions/a1/rollback`))).toBe(true)
    expect(fetchMock.mock.calls.some(([input]) =>
      String(input).includes(`/chats/${customId}/agent-actions/a2/confirm`))).toBe(true)
  }, 20_000)

  it('creates a chat from a subject and archives it from the sidebar', async () => {
    let archived = false
    const created = {
      id: customId,
      name: 'Calculus',
      template_id: 'general',
      subject_id: subjectId,
      status: 'active',
      message_count: 0,
    }

    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, 'http://localhost')
      const method = init?.method ?? 'GET'
      if (url.pathname === '/api/v1/auth/csrf') {
        return Response.json({ csrf_token: 'test-token' })
      }
      if (url.pathname === '/api/v1/chats' && method === 'GET') {
        return Response.json({
          mentor_chat: { id: mentorId, name_key: 'chat.mentor.name' },
          chats: archived ? [{ ...created, status: 'archived' }] : [],
        })
      }
      if (url.pathname === '/api/v1/curriculum/subjects') {
        return Response.json({
          subjects: [{
            id: subjectId,
            version: 1,
            name: 'Calculus',
            priority_weight: 1,
          }],
          next_cursor: null,
        })
      }
      if (url.pathname === '/api/v1/chats' && method === 'POST') {
        expect(JSON.parse(String(init?.body))).toEqual({
          name: 'Calculus',
          subject_id: subjectId,
        })
        return Response.json(created, { status: 201 })
      }
      if (url.pathname === `/api/v1/chats/${customId}/archive` && method === 'POST') {
        archived = true
        return Response.json({ id: customId, status: 'archived' })
      }
      if (url.pathname.endsWith('/messages') && method === 'GET') {
        return emptyHistory()
      }
      if (url.pathname === '/api/v1/llm/usage') return Response.json(usage)
      return new Response(null, { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<RouteView />, { initialPath: '/chat', locale: 'en' })

    fireEvent.click(await screen.findByRole('button', { name: 'New chat' }))
    const dialog = await screen.findByRole('dialog', { name: 'New chat' })
    fireEvent.change(within(dialog).getByLabelText(/Name/), {
      target: { value: '  Calculus  ' },
    })
    const subject = await within(dialog).findByRole('option', { name: 'Calculus' })
    fireEvent.change(within(dialog).getByLabelText('Topic'), {
      target: { value: subject.getAttribute('value') },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }))

    const archive = await screen.findByRole('button', {
      name: 'Archive “Calculus”',
    })
    fireEvent.click(archive)
    const confirm = await screen.findByRole('dialog', { name: 'Archive this chat?' })
    fireEvent.click(within(confirm).getByRole('button', { name: 'Archive' }))

    expect(await screen.findByRole('heading', { name: 'Archive' })).toBeVisible()
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([input, init]) =>
        String(input).includes(`/chats/${customId}/archive`)
        && init?.method === 'POST')).toBe(true)
    })
  }, 20_000)

  it('saves an assistant reply to a selected folder', async () => {
    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, 'http://localhost')
      const method = init?.method ?? 'GET'
      if (url.pathname === '/api/v1/auth/csrf') {
        return Response.json({ csrf_token: 'test-token' })
      }
      if (url.pathname === '/api/v1/chats') {
        return Response.json({
          mentor_chat: { id: mentorId, name_key: 'chat.mentor.name' },
          chats: [{
            id: customId,
            name: 'Algebra',
            template_id: 'math',
            status: 'active',
            message_count: 1,
          }],
        })
      }
      if (url.pathname === '/api/v1/llm/usage') return Response.json(usage)
      if (url.pathname === '/api/v1/storage/search') {
        return Response.json({
          nodes: [{
            id: 'folder-1',
            parent_id: null,
            kind: 'folder',
            name: 'Math',
          }],
          next_cursor: null,
        })
      }
      if (url.pathname.endsWith('/messages') && method === 'GET') {
        return Response.json({
          messages: [{
            id: 'assistant-1',
            role: 'assistant',
            content: '**Plan** for the week',
            created_at: '2026-12-08T10:00:00Z',
          }],
          has_more: false,
        })
      }
      if (url.pathname.endsWith('/save-note') && method === 'POST') {
        expect(JSON.parse(String(init?.body))).toEqual({
          title: 'Plan for the week',
          parent_id: 'folder-1',
        })
        return Response.json({ note_id: 'note-1' }, { status: 201 })
      }
      return new Response(null, { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<RouteView />, {
      initialPath: `/chat?chat=${customId}`,
      locale: 'en',
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Save to note' }))
    const dialog = await screen.findByRole('dialog', { name: 'Save to note' })
    const folder = await within(dialog).findByLabelText('Folder')
    await within(dialog).findByRole('option', { name: 'Math' })
    fireEvent.change(folder, { target: { value: 'folder-1' } })
    expect(within(dialog).getByLabelText('Title')).toHaveValue('Plan for the week')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('The note was saved.')).toBeVisible()
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([input, init]) =>
        String(input).includes(`/chats/${customId}/messages/assistant-1/save-note`)
        && init?.method === 'POST')).toBe(true)
    })
  }, 20_000)

  it('shows penalty and cooldown states from usage', async () => {
    const fetchMock = vi.fn(async (input: string) => {
      const url = new URL(input, 'http://localhost')
      if (url.pathname === '/api/v1/chats') {
        return Response.json({
          mentor_chat: { id: mentorId, name_key: 'chat.mentor.name' },
          chats: [],
        })
      }
      if (url.pathname.endsWith('/messages')) return emptyHistory()
      if (url.pathname === '/api/v1/llm/usage') {
        return Response.json({
          ...usage,
          tokens_used: 1000,
          tokens_remaining: 0,
          penalty_factor: 0.5,
        })
      }
      return new Response(null, { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<RouteView />, { initialPath: '/chat', locale: 'en' })

    expect(await screen.findByText('Reduced capacity')).toBeVisible()
    expect(screen.getByText(/factor 0.5/)).toBeVisible()
    expect(screen.getByText('0 of 1,000 left')).toBeVisible()
  }, 20_000)

  it('shows a cooldown banner when usage reports an active cooldown', async () => {
    const fetchMock = vi.fn(async (input: string) => {
      const url = new URL(input, 'http://localhost')
      if (url.pathname === '/api/v1/chats') {
        return Response.json({
          mentor_chat: { id: mentorId, name_key: 'chat.mentor.name' },
          chats: [],
        })
      }
      if (url.pathname.endsWith('/messages')) return emptyHistory()
      if (url.pathname === '/api/v1/llm/usage') {
        return Response.json({
          ...usage,
          cooldown_until: '2099-12-09T00:00:00Z',
        })
      }
      return new Response(null, { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<RouteView />, { initialPath: '/chat', locale: 'en' })

    expect(await screen.findByText('Safety cooldown')).toBeVisible()
    expect(screen.getByText(/safety cooldown is currently active/)).toBeVisible()
  }, 20_000)

  it('renames a chat from the sidebar without a duplicate chat list', async () => {
    const current = {
      id: customId,
      name: 'Algebra',
      template_id: 'math',
      status: 'active',
      message_count: 0,
    }
    let name = current.name

    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, 'http://localhost')
      const method = init?.method ?? 'GET'
      if (url.pathname === '/api/v1/auth/csrf') {
        return Response.json({ csrf_token: 'test-token' })
      }
      if (url.pathname === '/api/v1/chats' && method === 'GET') {
        return Response.json({
          mentor_chat: { id: mentorId, name_key: 'chat.mentor.name' },
          chats: [{ ...current, name }],
        })
      }
      if (url.pathname === `/api/v1/chats/${customId}` && method === 'PATCH') {
        expect(JSON.parse(String(init?.body))).toEqual({ name: 'Linear Algebra' })
        name = 'Linear Algebra'
        return Response.json({ ...current, name })
      }
      if (url.pathname.endsWith('/messages')) return emptyHistory()
      if (url.pathname === '/api/v1/llm/usage') return Response.json(usage)
      return new Response(null, { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<RouteView />, {
      initialPath: `/chat?chat=${customId}`,
      locale: 'en',
    })

    expect(screen.queryByRole('button', { name: 'Open the chat list' })).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'Rename “Algebra”' }))
    const dialog = await screen.findByRole('dialog', { name: 'Rename chat' })
    fireEvent.change(within(dialog).getByLabelText(/Name/), {
      target: { value: '  Linear Algebra  ' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('button', {
      name: 'Archive “Linear Algebra”',
    })).toBeVisible()
    expect((await screen.findAllByText('Linear Algebra')).length).toBeGreaterThan(0)
    expect(fetchMock.mock.calls.some(([input, init]) =>
      String(input).includes(`/chats/${customId}`)
      && init?.method === 'PATCH')).toBe(true)
  }, 20_000)
})

it('opens an archived thread, switches to the mentor and shows a streamed response', async () => {
  const archived = 'd3c1b0b1-3474-455a-a716-4952e07f9ce0'
  let stream: ReadableStreamDefaultController<Uint8Array> | undefined
  const body = new ReadableStream<Uint8Array>({ start(controller) { stream = controller } })
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const { pathname } = new URL(input, 'http://localhost')
    if (pathname === '/api/v1/chats') {
      return Response.json({
        mentor_chat: { id: mentorId, name_key: 'chat.mentor.name' },
        chats: [{ id: archived, name: 'Previous course', status: 'archived' }],
      })
    }
    if (pathname === '/api/v1/auth/csrf') return Response.json({ csrf_token: 'test-token' })
    if (pathname === `/api/v1/chats/${archived}/messages`) {
      return Response.json({ messages: [{
        id: 'old', role: 'assistant', content: 'Archived response', created_at: '',
      }], has_more: false })
    }
    if (pathname === `/api/v1/chats/${mentorId}/messages`) {
      if (init?.method === 'POST') return new Response(body, {
        headers: { 'Content-Type': 'text/event-stream' },
      })
      return Response.json({ messages: [], has_more: false })
    }
    return new Response(null, { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  renderWithProviders(<RouteView />, { initialPath: `/chat?chat=${archived}`, locale: 'en' })
  expect(await screen.findByText('Archived response')).toBeVisible()
  expect(screen.queryByRole('textbox', { name: 'Message to the mentor' })).toBeNull()

  const picker = screen.getByRole('button', { name: 'Message history: Previous course' })
  expect(picker).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(picker)
  expect(picker).toHaveAttribute('aria-expanded', 'true')
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(picker).toHaveFocus()
  expect(picker).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(picker)
  fireEvent.click(screen.getByRole('button', { name: 'Mentor' }))
  expect(picker).toHaveAttribute('aria-expanded', 'false')
  const prompt = await screen.findByRole('button', { name: 'Quiz me' })
  fireEvent.click(prompt)
  const input = screen.getByRole('textbox', { name: 'Message to the mentor' })
  expect(input).toHaveFocus()
  expect(input).toHaveValue('Ask me a few questions to check what I understand.')
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)

  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() => {
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true)
  })
  fireEvent.click(screen.getByRole('button', { name: 'Message history: Mentor' }))
  expect(screen.getByRole('button', { name: 'Previous course' })).toBeDisabled()
  const encode = (event: object) => new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`)
  stream?.enqueue(encode({ type: 'delta', text: 'First question' }))
  expect(await screen.findByText('First question')).toBeVisible()
  stream?.enqueue(encode({ type: 'delta', text: ': what did you learn?' }))
  stream?.enqueue(encode({ type: 'done', message_id: 'streamed' }))
  stream?.close()
  expect(await screen.findByText('First question: what did you learn?')).toBeVisible()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Previous course' })).toBeEnabled())
}, 20_000)
