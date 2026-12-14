import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { Button, EmptyState, Icon } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { useRouter } from '../../router/useRouter'
import { AgentConfirmationCard } from './AgentConfirmationCard'
import { ChatMarkdown } from './ChatMarkdown'
import { LLMBudgetIndicator, LimitStateBanner } from './ChatUsage'
import { useChats } from './ChatsProvider'
import { SaveNoteDialog } from './SaveNoteDialog'
import {
  chatErrorKey,
  getMessages,
  getUsage,
  isLimitError,
  retryAt,
  sendChatMessage,
  type AgentAction,
  type ChatMessage,
  type LlmUsage,
} from './chat-api'

function ChatBubble({
  message,
  streaming = false,
}: {
  message: ChatMessage
  streaming?: boolean
}) {
  const { locale, t } = useI18n()
  const isUser = message.role === 'user'
  const time = message.created_at
    ? new Intl.DateTimeFormat(locale, {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(message.created_at))
    : ''

  return (
    <article
      className={[
        'chat-bubble',
        isUser ? 'chat-bubble-user' : 'chat-bubble-assistant',
      ].join(' ')}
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
  const { t } = useI18n()
  const { location } = useRouter()
  const inputId = useId()
  const {
    data: chatList,
    loading,
    error,
    ensureLoaded,
    reload,
  } = useChats()
  const [activeChatId, setActiveChatId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [actions, setActions] = useState<Record<string, AgentAction>>({})
  const [draft, setDraft] = useState('')
  const [usage, setUsage] = useState<LlmUsage | null>(null)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [sendError, setSendError] = useState('')
  const [limit, setLimit] = useState<{ key: string; resetAt: string | null } | null>(null)
  const [notice, setNotice] = useState('')
  const [sending, setSending] = useState(false)
  const [streaming, setStreaming] = useState('')
  const [historyAttempt, setHistoryAttempt] = useState(0)
  const [saveMessage, setSaveMessage] = useState<ChatMessage | null>(null)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    ensureLoaded()
  }, [ensureLoaded])

  useEffect(() => {
    if (!chatList) return
    const requested = new URLSearchParams(location.search).get('chat')
    const ids = [chatList.mentor_chat.id, ...chatList.chats.map((chat) => chat.id)]
    setActiveChatId((current) => {
      if (requested) return ids.includes(requested) ? requested : chatList.mentor_chat.id
      if (location.pathname === '/chat') return chatList.mentor_chat.id
      return current
    })
  }, [chatList, location.pathname, location.search])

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
  }, [])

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
  }, [activeChatId, historyAttempt])

  useEffect(() => {
    setActions({})
    setSaveMessage(null)
    setMessages([])
    setStreaming('')
    setHistoryError('')
    setSendError('')
    setLimit(null)
    setNotice('')
    if (activeChatId) setHistoryLoading(true)
  }, [activeChatId])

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
    setNotice('')
    setLimit(null)
    setSending(true)
    setStreaming('')

    try {
      const result = await sendChatMessage(activeChatId, content, setStreaming)
      setMessages((previous) => {
        const withoutOptimistic = previous.filter((message) => message.id !== optimistic.id)
        return [
          ...withoutOptimistic,
          result.userMessage ?? optimistic,
          result.assistantMessage,
        ]
      })
      if (result.agentAction) {
        setActions((previous) => ({
          ...previous,
          [result.assistantMessage.id]: result.agentAction as AgentAction,
        }))
      }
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
      if (isLimitError(failure)) {
        setSendError('')
        setLimit({ key: chatErrorKey(failure), resetAt: retryAt(failure) })
      } else {
        setSendError(chatErrorKey(failure))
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

  function retryChats() {
    reload()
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
  const activeChat = chatList.chats.find((chat) => chat.id === activeChatId)
  const activeLabel = activeChat?.name ?? t(mentor.name_key)
  const readOnly = activeChat?.status === 'archived'

  return (
    <section className="flex flex-col gap-4">
      <header className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <h1 className="type-title text-ink">{t('chat.title')}</h1>
          <p className="truncate type-caption text-ink-muted">{activeLabel}</p>
        </div>
        <LLMBudgetIndicator usage={usage} />
      </header>

      <div className="flex min-w-0 flex-col gap-3">
          <LimitStateBanner
            usage={usage}
            errorKey={limit?.key ?? null}
            resetAt={limit?.resetAt ?? null}
          />
          {!limit && sendError ? (
            <p role="alert" className="type-body-sm text-error">{t(sendError)}</p>
          ) : null}
          {historyError ? (
            <div role="alert" className="space-y-2">
              <p className="type-body-sm text-error">{t(historyError)}</p>
              <Button variant="ghost" onClick={retryHistory}>
                {t('common.actions.retry')}
              </Button>
            </div>
          ) : null}
          {notice ? (
            <p role="status" className="type-body-sm text-teal-500">{t(notice)}</p>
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
              <div key={message.id} className="flex flex-col gap-2">
                <ChatBubble message={message} />
                {actions[message.id] ? (
                  <AgentConfirmationCard
                    action={actions[message.id]}
                    chatId={activeChatId ?? mentor.id}
                    onUpdate={(next) => setActions((previous) => ({
                      ...previous,
                      [message.id]: next,
                    }))}
                  />
                ) : null}
                {message.role === 'assistant' ? (
                  <div className="flex justify-end">
                    <Button
                      size="sm"
                      variant="ghost"
                      leadingIcon={<Icon name="notePlus" size={16} />}
                      onClick={() => setSaveMessage(message)}
                    >
                      {t('chat.save.action')}
                    </Button>
                  </div>
                ) : null}
              </div>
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
      </div>

      <SaveNoteDialog
        open={saveMessage !== null}
        chatId={activeChatId ?? mentor.id}
        message={saveMessage}
        onClose={() => setSaveMessage(null)}
        onSaved={() => setNotice('chat.save.success')}
      />
    </section>
  )
}
