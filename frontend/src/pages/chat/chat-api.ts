import { clearCsrfToken, prepareAuth } from '../../auth/api'
import { detectLocale } from '../../i18n/catalog'
import { ApiError, apiRequest, readJson } from '../../lib/api'

export type ChatRole = 'user' | 'assistant'

export interface ChatMessage {
  id: string
  role: ChatRole
  content: string
  created_at: string
}

export interface ChatSummary {
  id: string
  name?: string
  name_key?: string
  template_id?: string
  status?: string
  message_count?: number
}

export interface ChatList {
  mentor_chat: { id: string; name_key: string }
  chats: ChatSummary[]
}

export interface ChatHistory {
  messages: ChatMessage[]
  has_more: boolean
}

export interface LlmUsage {
  plan: string
  period_start?: string
  reset_at: string | null
  timezone?: string
  tokens_used: number
  tokens_limit: number | null
  tokens_remaining: number | null
  penalty_factor?: number
  cooldown_until?: string | null
  key_source?: 'system' | 'own' | null
}

export interface SendResult {
  userMessage: ChatMessage | null
  assistantMessage: ChatMessage
  remainingTokens: number | null
  resetAt: string | null
}

interface MessageExchange {
  user_message: ChatMessage
  assistant_message: ChatMessage
}

export function chatErrorKey(error: unknown): string {
  if (!(error instanceof ApiError)) return 'chat.errors.request'
  switch (error.code) {
    case 'UNAUTHENTICATED':
      return 'chat.errors.session'
    case 'NOT_FOUND':
    case 'CHAT_NOT_FOUND':
      return 'chat.errors.missing'
    case 'CHAT_MESSAGE_TOO_LONG':
      return 'chat.errors.tooLong'
    case 'LLM_LIMIT_EXCEEDED':
      return 'chat.errors.limit'
    case 'SAFETY_COOLDOWN':
      return 'chat.errors.cooldown'
    case 'RATE_LIMITED':
      return 'chat.errors.rate'
    case 'LLM_PROVIDER_UNAVAILABLE':
      return 'chat.errors.provider'
    case 'CHAT_ARCHIVED_READONLY':
      return 'chat.readonly'
    default:
      return 'chat.errors.request'
  }
}

export function isLimitError(error: unknown): boolean {
  return error instanceof ApiError
    && ['LLM_LIMIT_EXCEEDED', 'SAFETY_COOLDOWN', 'RATE_LIMITED'].includes(error.code)
}

export function retryAt(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.retryAfter === null) return null
  return new Date(Date.now() + error.retryAfter * 1000).toISOString()
}

export function listChats(signal?: AbortSignal): Promise<ChatList> {
  return apiRequest('/chats', { signal, headers: { 'Accept-Language': detectLocale() } })
    .then(readJson<ChatList>)
}

export function getMessages(chatId: string, signal?: AbortSignal): Promise<ChatHistory> {
  const params = new URLSearchParams({ limit: '50' })
  return apiRequest(`/chats/${encodeURIComponent(chatId)}/messages?${params}`, { signal })
    .then(readJson<ChatHistory>)
}

export function getUsage(signal?: AbortSignal): Promise<LlmUsage> {
  return apiRequest('/llm/usage', { signal }).then(readJson<LlmUsage>)
}

const messageEndpoint = (chatId: string) =>
  `/chats/${encodeURIComponent(chatId)}/messages`

async function postMessage(chatId: string, content: string): Promise<Response> {
  const send = async () => {
    const headers = new Headers({
      'Content-Type': 'application/json',
      Accept: 'text/event-stream, application/json',
      'Accept-Language': detectLocale(),
    })
    headers.set('X-CSRF-Token', await prepareAuth())
    return apiRequest(messageEndpoint(chatId), {
      method: 'POST',
      headers,
      body: JSON.stringify({ content }),
    })
  }
  try {
    return await send()
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'CSRF_INVALID') throw error
    clearCsrfToken()
    return send()
  }
}

function readStreamEvent(event: unknown): {
  type: 'delta' | 'done' | 'error'
  text?: string
  code?: string
  messageId?: string
  remainingTokens?: number | null
  resetAt?: string | null
} | null {
  if (!event || typeof event !== 'object') return null
  const record = event as Record<string, unknown>
  if (record.type === 'delta' && typeof record.text === 'string') {
    return { type: 'delta', text: record.text }
  }
  if (record.type === 'done') {
    return {
      type: 'done',
      messageId: typeof record.message_id === 'string' ? record.message_id : undefined,
      remainingTokens: typeof record.remaining_tokens === 'number'
        ? record.remaining_tokens
        : null,
      resetAt: typeof record.reset_at === 'string' ? record.reset_at : null,
    }
  }
  if (record.type === 'error') {
    return {
      type: 'error',
      code: typeof record.code === 'string' ? record.code : 'STREAM_ERROR',
    }
  }
  return null
}

async function readEventStream(
  response: Response,
  onDelta?: (text: string) => void,
): Promise<SendResult> {
  if (!response.body) throw new ApiError(response.status, 'INVALID_RESPONSE')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  let done: { messageId: string; remainingTokens: number | null; resetAt: string | null } | null = null

  while (true) {
    const chunk = await reader.read()
    if (chunk.done) break
    buffer += decoder.decode(chunk.value, { stream: true })
    const blocks = buffer.split(/\r?\n\r?\n/)
    buffer = blocks.pop() ?? ''

    for (const block of blocks) {
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
        .join('\n')
      if (!data) continue

      let parsed: unknown
      try {
        parsed = JSON.parse(data)
      } catch {
        continue
      }
      const event = readStreamEvent(parsed)
      if (!event) continue
      if (event.type === 'error') {
        throw new ApiError(response.status, event.code ?? 'STREAM_ERROR')
      }
      if (event.type === 'delta' && event.text) {
        content += event.text
        onDelta?.(content)
      }
      if (event.type === 'done') {
        done = {
          messageId: event.messageId ?? `stream-${Date.now()}`,
          remainingTokens: event.remainingTokens ?? null,
          resetAt: event.resetAt ?? null,
        }
      }
    }
  }

  if (!done) throw new ApiError(response.status, 'INVALID_RESPONSE')
  return {
    userMessage: null,
    assistantMessage: {
      id: done.messageId,
      role: 'assistant',
      content,
      created_at: new Date().toISOString(),
    },
    remainingTokens: done.remainingTokens,
    resetAt: done.resetAt,
  }
}

export async function sendChatMessage(
  chatId: string,
  content: string,
  onDelta?: (text: string) => void,
): Promise<SendResult> {
  const response = await postMessage(chatId, content)
  const type = response.headers.get('Content-Type') ?? ''
  if (type.includes('text/event-stream')) {
    return readEventStream(response, onDelta)
  }
  const body = await readJson<MessageExchange>(response)
  return {
    userMessage: body.user_message,
    assistantMessage: body.assistant_message,
    remainingTokens: null,
    resetAt: null,
  }
}
