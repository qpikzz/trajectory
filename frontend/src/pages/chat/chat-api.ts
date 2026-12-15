import { clearCsrfToken, prepareAuth } from '../../auth/api'
import { detectLocale } from '../../i18n/catalog'
import { ApiError, apiRequest, readJson } from '../../lib/api'

export type ChatRole = 'user' | 'assistant'
export type ChatStatus = 'active' | 'archived'
export type ChatStatusFilter = ChatStatus | 'all'
export type ChatTemplateId =
  | 'general'
  | 'time_management'
  | 'psychology'
  | 'motivation'
  | 'communication'
  | 'career'
  | 'critical_thinking'
  | 'math'
  | 'programming'
  | 'science'
  | 'humanities'
  | 'exam'
  | 'planning'

export const CHAT_BASE_TOPICS: ChatTemplateId[] = [
  'general',
  'time_management',
  'psychology',
  'motivation',
  'communication',
  'career',
  'critical_thinking',
]

export const CHAT_TEMPLATES: ChatTemplateId[] = [
  ...CHAT_BASE_TOPICS,
  'math',
  'programming',
  'science',
  'humanities',
  'exam',
  'planning',
]

export interface CreateChatInput {
  name: string
  template_id?: ChatTemplateId
  subject_id?: string
}

export function normalizeChatName(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, ' ').trim()
}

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
  subject_id?: string | null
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

export interface AgentAction {
  id: string
  tool: string
  status: 'proposed' | 'applied' | 'rejected' | 'rolled_back' | string
  tainted: boolean
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  created_at?: string | null
  confirmation_required: boolean
  rollback_available: boolean
}

export interface SendResult {
  userMessage: ChatMessage | null
  assistantMessage: ChatMessage
  remainingTokens: number | null
  resetAt: string | null
  agentAction: AgentAction | null
}

export interface StorageFolder {
  id: string
  parent_id: string | null
  kind: 'folder'
  name: string
  name_key?: string | null
  is_system?: boolean
}

interface MessageExchange {
  user_message: ChatMessage
  assistant_message: ChatMessage
  agent_action?: unknown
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
    case 'CHAT_LIMIT_EXCEEDED':
      return 'chat.errors.chatLimit'
    case 'MENTOR_RENAME_FORBIDDEN':
      return 'chat.errors.mentorRename'
    case 'VALIDATION_ERROR':
      return 'chat.errors.validation'
    case 'TOOL_CONFIRMATION_EXPIRED':
      return 'chat.confirmation.expired'
    case 'TOOL_ROLLBACK_UNAVAILABLE':
      return 'chat.confirmation.unavailable'
    case 'TOOL_LIMIT_EXCEEDED':
      return 'chat.errors.toolLimit'
    case 'NOTE_TOO_LARGE':
      return 'chat.save.errors.tooLarge'
    case 'SYSTEM_NODE_READONLY':
      return 'chat.save.errors.folder'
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

export function listChats(
  signal?: AbortSignal,
  status: ChatStatusFilter = 'all',
): Promise<ChatList> {
  const params = new URLSearchParams()
  if (status !== 'all') params.set('status', status)
  const query = params.size ? `?${params}` : ''
  return apiRequest(`/chats${query}`, {
    signal,
    headers: { 'Accept-Language': detectLocale() },
  }).then(readJson<ChatList>)
}

export function createChat(input: CreateChatInput): Promise<ChatSummary> {
  return csrfRequest('/chats', {
    method: 'POST',
    body: JSON.stringify(input),
  }).then(readJson<ChatSummary>)
}

export function renameChat(chatId: string, name: string): Promise<ChatSummary> {
  return csrfRequest(`/chats/${encodeURIComponent(chatId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  }).then(readJson<ChatSummary>)
}

export function archiveChat(chatId: string): Promise<{ id: string; status: string }> {
  return csrfRequest(`/chats/${encodeURIComponent(chatId)}/archive`, {
    method: 'POST',
  }).then(readJson<{ id: string; status: string }>)
}

export function confirmAgentAction(
  chatId: string,
  actionId: string,
  decision: 'confirm' | 'reject',
): Promise<AgentAction> {
  return csrfRequest(
    `/chats/${encodeURIComponent(chatId)}/agent-actions/${encodeURIComponent(actionId)}/confirm`,
    { method: 'POST', body: JSON.stringify({ decision }) },
  ).then(readJson<AgentAction>)
}

export function rollbackAgentAction(
  chatId: string,
  actionId: string,
): Promise<AgentAction> {
  return csrfRequest(
    `/chats/${encodeURIComponent(chatId)}/agent-actions/${encodeURIComponent(actionId)}/rollback`,
    { method: 'POST' },
  ).then(readJson<AgentAction>)
}

export function saveNote(
  chatId: string,
  messageId: string,
  input: { title?: string; parent_id?: string | null },
): Promise<{ note_id: string }> {
  return csrfRequest(
    `/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(messageId)}/save-note`,
    {
      method: 'POST',
      body: JSON.stringify({
        title: input.title?.trim() || undefined,
        parent_id: input.parent_id || undefined,
      }),
    },
  ).then(readJson<{ note_id: string }>)
}

export function getMessages(chatId: string, signal?: AbortSignal): Promise<ChatHistory> {
  const params = new URLSearchParams({ limit: '50' })
  return apiRequest(`/chats/${encodeURIComponent(chatId)}/messages?${params}`, { signal })
    .then(readJson<ChatHistory>)
}

export function getUsage(signal?: AbortSignal): Promise<LlmUsage> {
  return apiRequest('/llm/usage', { signal }).then(readJson<LlmUsage>)
}

export async function listFolders(signal?: AbortSignal): Promise<StorageFolder[]> {
  const folders: StorageFolder[] = []
  const seen = new Set<string>()
  let cursor: string | null = null

  for (let page = 0; page < 20; page += 1) {
    const params = new URLSearchParams({ kind: 'folder', limit: '100', sort: 'name' })
    if (cursor) params.set('cursor', cursor)
    const result = await apiRequest(`/storage/search?${params}`, { signal })
      .then(readJson<{ nodes: StorageFolder[]; next_cursor: string | null }>)
    if (signal?.aborted) return folders

    for (const node of result.nodes) {
      if (node.kind === 'folder' && !node.is_system && !seen.has(node.id)) {
        seen.add(node.id)
        folders.push(node)
      }
    }

    const next = result.next_cursor
    if (!next || seen.has(next)) break
    cursor = next
  }

  return folders
}

const messageEndpoint = (chatId: string) =>
  `/chats/${encodeURIComponent(chatId)}/messages`

async function csrfRequest(path: string, init: RequestInit = {}): Promise<Response> {
  const send = async () => {
    const headers = new Headers(init.headers)
    if (!headers.has('Content-Type') && init.body) {
      headers.set('Content-Type', 'application/json')
    }
    if (!headers.has('Accept')) headers.set('Accept', 'application/json')
    headers.set('Accept-Language', detectLocale())
    headers.set('X-CSRF-Token', await prepareAuth())
    return apiRequest(path, { ...init, headers })
  }
  try {
    return await send()
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'CSRF_INVALID') throw error
    clearCsrfToken()
    return send()
  }
}

async function postMessage(chatId: string, content: string): Promise<Response> {
  return csrfRequest(messageEndpoint(chatId), {
    method: 'POST',
    headers: { Accept: 'text/event-stream, application/json' },
    body: JSON.stringify({ content }),
  })
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function readAgentAction(value: unknown): AgentAction | null {
  const record = asRecord(value)
  if (!record) return null
  if (
    typeof record.id !== 'string'
    || typeof record.tool !== 'string'
    || typeof record.status !== 'string'
  ) {
    return null
  }
  return {
    id: record.id,
    tool: record.tool,
    status: record.status,
    tainted: record.tainted === true,
    before: asRecord(record.before),
    after: asRecord(record.after),
    created_at: typeof record.created_at === 'string' ? record.created_at : null,
    confirmation_required: record.confirmation_required === true,
    rollback_available: record.rollback_available === true,
  }
}

function readStreamEvent(event: unknown): {
  type: 'delta' | 'done' | 'error'
  text?: string
  code?: string
  messageId?: string
  remainingTokens?: number | null
  resetAt?: string | null
  agentAction?: AgentAction | null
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
      agentAction: readAgentAction(record.agent_action),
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
  let done: {
    messageId: string
    remainingTokens: number | null
    resetAt: string | null
    agentAction: AgentAction | null
  } | null = null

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
          agentAction: event.agentAction ?? null,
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
    agentAction: done.agentAction,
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
    agentAction: readAgentAction(body.agent_action),
  }
}
