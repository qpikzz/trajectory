import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearCsrfToken } from '../../auth/api'
import { sendChatMessage } from './chat-api'

afterEach(() => {
  clearCsrfToken()
  vi.unstubAllGlobals()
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

describe('chat api streaming', () => {
  it('assembles delta events and returns the terminal usage', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const url = new URL(input, 'http://localhost')
      if (url.pathname === '/api/v1/auth/csrf') {
        return Response.json({ csrf_token: 'test-token' })
      }
      return streamResponse([
        'data: {"type":"delta","text":"Hel"}\n\n',
        'data: {"type":"delta","text":"lo"}\n\n',
        'data: {"type":"done","message_id":"m1","remaining_tokens":42,"reset_at":"2026-12-10T00:00:00Z","agent_action":{"id":"a1","tool":"create_note","status":"proposed","tainted":true,"before":null,"after":{"title":"Plan"},"confirmation_required":true,"rollback_available":false}}\n\n',
      ])
    }))

    const deltas: string[] = []
    const result = await sendChatMessage('chat-1', 'Hi', (text) => deltas.push(text))

    expect(deltas).toEqual(['Hel', 'Hello'])
    expect(result.userMessage).toBeNull()
    expect(result.assistantMessage).toMatchObject({
      id: 'm1',
      role: 'assistant',
      content: 'Hello',
    })
    expect(result.remainingTokens).toBe(42)
    expect(result.resetAt).toBe('2026-12-10T00:00:00Z')
    expect(result.agentAction).toMatchObject({
      id: 'a1',
      tool: 'create_note',
      status: 'proposed',
      tainted: true,
      before: null,
      after: { title: 'Plan' },
      confirmation_required: true,
      rollback_available: false,
    })
  })
})
