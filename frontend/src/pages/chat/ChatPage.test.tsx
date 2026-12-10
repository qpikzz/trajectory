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
