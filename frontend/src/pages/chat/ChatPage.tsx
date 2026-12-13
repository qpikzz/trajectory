import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { Button, EmptyState, Icon, ProgressBar } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { useRouter } from '../../router/useRouter'
import { notifyGuideEvidence } from '../guide/guide-api'
import { ChatMarkdown } from './ChatMarkdown'
import {
  chatErrorKey,
  getMessages,
  getUsage,
  isLimitError,
  listChats,
  retryAt,
  sendChatMessage,
  type ChatList,
  type ChatMessage,
  type LlmUsage,
} from './chat-api'

function formatDateTime(locale: string, iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function BudgetIndicator({ usage }: { usage: LlmUsage | null }) {
  const { locale, t } = useI18n()
  if (!usage) return null

  if (usage.tokens_limit === null || usage.tokens_remaining === null) {
    return <p className="type-caption text-ink-muted">{t('chat.usage.ownKey')}</p>
  }

  const format = new Intl.NumberFormat(locale)
  const reset = formatDateTime(locale, usage.reset_at)
  return (
    <div className="flex w-full max-w-64 flex-col gap-1">
      <span className="type-caption text-ink-2">
        {t('chat.usage.remaining', {
          remaining: format.format(usage.tokens_remaining),
          limit: format.format(usage.tokens_limit),
        })}
      </span>
      <ProgressBar
        value={usage.tokens_remaining}
        max={usage.tokens_limit}
        showValue={false}
        label={t('chat.usage.label')}
      />
      {reset ? (
        <span className="type-caption text-ink-muted">
          {t('chat.usage.reset', { time: reset })}
        </span>
      ) : null}
    </div>
  )
}

function ChatBubble({
  message,
  streaming = false,
}: {
  message: ChatMessage
  streaming?: boolean
}) {
  const { locale, t } = useI18n()
  const isUser = message.role === 'user'
  const time = formatDateTime(locale, message.created_at)

  return (
    <article
      className={cn(
        'chat-bubble',
        isUser ? 'chat-bubble-user' : 'chat-bubble-assistant',
      )}
    >
      <span className="sr-only">
        {t(isUser ? 'chat.role.user' : 'chat.role.assistant')}
      </span>
      {isUser ? (
        <p className="whitespace-pre-wrap break-words type-body">
          {message.content}
        </p>
      ) : (
        <ChatMarkdown content={message.content} />
      )}
      {streaming ? <span className="chat-caret" aria-hidden="true" /> : null}
      {time ? (
        <time dateTime={message.created_at} className="chat-time type-caption">
          {time}
        </time>
      ) : null}
    </article>
  )
}

export function ChatPage() {
  const { locale, t } = useI18n()
  const { location } = useRouter()
  const inputId = useId()
  const [chatList, setChatList] = useState<ChatList | null>(null)
  const [activeChatId, setActiveChatId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [usage, setUsage] = useState<LlmUsage | null>(null)
  const [loading, setLoading] = useState(true)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [error, setError] = useState('')
  const [historyError, setHistoryError] = useState('')
  const [sendError, setSendError] = useState('')
  const [limit, setLimit] = useState<{ key: string; resetAt: string | null } | null>(null)
  const [sending, setSending] = useState(false)
  const [streaming, setStreaming] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [historyAttempt, setHistoryAttempt] = useState(0)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    listChats(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setChatList(result)
        notifyGuideEvidence()
        setHistoryLoading(true)
        setActiveChatId((current) => {
          const ids = [result.mentor_chat.id, ...result.chats.map((chat) => chat.id)]
          return current && ids.includes(current) ? current : result.mentor_chat.id
        })
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(chatErrorKey(failure))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [attempt])

  useEffect(() => {
    if (!chatList) return
    const requested = new URLSearchParams(location.search).get('chat')
    if (!requested) return
    const ids = [chatList.mentor_chat.id, ...chatList.chats.map((chat) => chat.id)]
    if (ids.includes(requested)) setActiveChatId(requested)
  }, [chatList, location.search])

  useEffect(() => {
    const controller = new AbortController()
    getUsage(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setUsage(result)
      })
      .catch(() => {
        if (!controller.signal.aborted) setUsage(null)
      })
    return () => controller.abort()
  }, [attempt])

  useEffect(() => {
    if (!activeChatId) return
    const controller = new AbortController()
    getMessages(activeChatId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setMessages(result.messages)
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setHistoryError(chatErrorKey(failure))
      })
      .finally(() => {
        if (!controller.signal.aborted) setHistoryLoading(false)
      })
    return () => controller.abort()
  }, [activeChatId, historyAttempt, attempt])

  useEffect(() => {
    const node = logRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [messages, streaming, sending])

  async function submit() {
    const content = draft.trim()
    if (!content || !activeChatId || sending) return

    const optimistic: ChatMessage = {
      id: `local-${Date.now()}`,
      role: 'user',
      content,
      created_at: new Date().toISOString(),
    }
    setMessages((previous) => [...previous, optimistic])
    setDraft('')
    setSendError('')
    setLimit(null)
    setSending(true)
    setStreaming('')

    try {
      const result = await sendChatMessage(activeChatId, content, setStreaming)
      notifyGuideEvidence()
      setMessages((previous) => {
        const withoutOptimistic = previous.filter((message) => message.id !== optimistic.id)
        return [
          ...withoutOptimistic,
          result.userMessage ?? optimistic,
          result.assistantMessage,
        ]
      })
      setUsage((previous) => {
        if (!previous) return previous
        return {
          ...previous,
          tokens_remaining: result.remainingTokens ?? previous.tokens_remaining,
          reset_at: result.resetAt ?? previous.reset_at,
        }
      })
    } catch (failure) {
      setMessages((previous) => previous.filter((message) => message.id !== optimistic.id))
      setDraft(content)
      setSendError(chatErrorKey(failure))
      if (isLimitError(failure)) {
        setLimit({ key: chatErrorKey(failure), resetAt: retryAt(failure) })
      }
    } finally {
      setSending(false)
      setStreaming('')
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void submit()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void submit()
    }
  }

  function selectChat(id: string) {
    if (id === activeChatId || sending) return
    setActiveChatId(id)
    setHistoryLoading(true)
    setHistoryError('')
    setSendError('')
    setLimit(null)
    setMessages([])
    setStreaming('')
  }

  function retryChats() {
    setLoading(true)
    setError('')
    setAttempt((value) => value + 1)
  }

  function retryHistory() {
    setHistoryLoading(true)
    setHistoryError('')
    setHistoryAttempt((value) => value + 1)
  }

  if (loading) {
    return (
      <section className="flex flex-col gap-4">
        <header>
          <h1 className="type-title text-ink">{t('chat.title')}</h1>
        </header>
        <p role="status">{t('common.states.loading')}</p>
      </section>
    )
  }

  if (error || !chatList) {
    return (
      <section className="flex flex-col gap-4">
        <header>
          <h1 className="type-title text-ink">{t('chat.title')}</h1>
        </header>
        <div role="alert" className="space-y-3">
          <p>{t(error || 'chat.errors.request')}</p>
          <Button variant="ghost" onClick={retryChats}>
            {t('common.actions.retry')}
          </Button>
        </div>
      </section>
    )
  }

  const mentor = chatList.mentor_chat
  const tabs = [
    { id: mentor.id, label: t(mentor.name_key) },
    ...chatList.chats.map((chat) => ({
      id: chat.id,
      label: chat.name ?? t('chat.untitled'),
    })),
  ]
  const activeChat = chatList.chats.find((chat) => chat.id === activeChatId)
  const activeLabel = activeChat?.name ?? t(mentor.name_key)
  const readOnly = activeChat?.status === 'archived'
  const reset = limit ? formatDateTime(locale, limit.resetAt) : ''

  return (
    <section className="flex flex-col gap-4">
      <header className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="type-title text-ink">{t('chat.title')}</h1>
          <p className="type-caption text-ink-muted">{activeLabel}</p>
        </div>
        <BudgetIndicator usage={usage} />
      </header>

      <nav aria-label={t('chat.tabs')} className="flex flex-wrap gap-2">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            disabled={sending}
            data-guide-target={tab.id === mentor.id ? 'mentor' : undefined}
            aria-current={tab.id === activeChatId ? 'page' : undefined}
            onClick={() => selectChat(tab.id)}
            className={cn(
              'focus-ring min-h-9 rounded-sm px-3 type-button disabled:cursor-not-allowed disabled:opacity-45',
              tab.id === activeChatId
                ? 'bg-teal-100 text-teal-500'
                : 'text-ink-2 hover:bg-bg-raised',
            )}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {limit ? (
        <div role="alert" className="space-y-1 rounded-sm bg-warning-100 p-3 text-ink">
          <p className="type-title">{t('chat.limit.title')}</p>
          <p className="type-body-sm">{t(limit.key)}</p>
          <p className="type-caption">
            {reset
              ? t('chat.limit.reset', { time: reset })
              : t('chat.limit.retry')}
          </p>
        </div>
      ) : sendError ? (
        <p role="alert" className="type-body-sm text-error">{t(sendError)}</p>
      ) : historyError ? (
        <div role="alert" className="space-y-2">
          <p className="type-body-sm text-error">{t(historyError)}</p>
          <Button variant="ghost" onClick={retryHistory}>
            {t('common.actions.retry')}
          </Button>
        </div>
      ) : null}

      <div
        ref={logRef}
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
        aria-label={t('chat.log')}
        className="chat-log flex min-h-64 flex-col gap-3 overflow-y-auto rounded-md border border-border-subtle bg-bg-base p-3"
      >
        {historyLoading ? (
          <p role="status">{t('common.states.loading')}</p>
        ) : !messages.length && !streaming && !sending ? (
          <EmptyState
            illustration={<Icon name="chat" size={24} />}
            title={t('chat.empty.title')}
            description={t('chat.empty.body')}
          />
        ) : null}

        {messages.map((message) => (
          <ChatBubble key={message.id} message={message} />
        ))}

        {streaming ? (
          <ChatBubble
            message={{
              id: 'streaming',
              role: 'assistant',
              content: streaming,
              created_at: '',
            }}
            streaming
          />
        ) : null}

        {sending && !streaming ? (
          <p role="status" className="type-caption text-ink-muted">
            {t('chat.states.sending')}
          </p>
        ) : null}
      </div>

      {readOnly ? (
        <p role="status" className="type-body-sm text-ink-muted">{t('chat.readonly')}</p>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-2">
          <label htmlFor={inputId} className="type-body-sm font-medium text-ink">
            {t('chat.input.label')}
          </label>
          <textarea
            data-guide-target={activeChatId === mentor.id ? 'message' : undefined}
            id={inputId}
            value={draft}
            rows={3}
            placeholder={t('chat.input.placeholder')}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleKeyDown}
            className="min-h-20 w-full resize-y rounded-sm border border-border bg-surface px-3 py-2 type-body text-ink placeholder:text-ink-muted focus-ring"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="type-caption text-ink-muted">{t('chat.input.hint')}</span>
            <Button
              type="submit"
              loading={sending}
              disabled={!draft.trim() || historyLoading}
            >
              {t('chat.input.send')}
            </Button>
          </div>
        </form>
      )}
    </section>
  )
}
