import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RouteView } from '../../app/RouteView'
import { clearCsrfToken } from '../../auth/api'
import { renderWithProviders } from '../../test/render'

const mentorId = 'd3c1b0b1-3474-455a-a716-4952e07f9cef'

afterEach(() => {
  clearCsrfToken()
  vi.unstubAllGlobals()
  window.sessionStorage.clear()
})

describe('chat page', () => {
  it('renders history safely, sends a message and shows the token budget', async () => {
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
        return Response.json({
          plan: 'free',
          reset_at: '2026-12-09T00:00:00Z',
          tokens_used: 500,
          tokens_limit: 1000,
          tokens_remaining: 500,
        })
      }
      if (url.pathname === `/api/v1/chats/${mentorId}/messages` && method === 'POST') {
        expect(new Headers(init?.headers).get('X-CSRF-Token')).toBe('test-token')
        expect(JSON.parse(String(init?.body))).toEqual({ content: 'How do I start?' })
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
        return Response.json({ messages: [], has_more: false })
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
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    expect(await screen.findByText('Limit reached')).toBeVisible()
    expect(screen.getByText(/The limit resets/)).toBeVisible()
    expect(input).toHaveValue('One more question')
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
