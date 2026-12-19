import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { useDisclosure } from '../../components/ui/useDisclosure'
import { BrandLogo, Button, Icon } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { useRouter } from '../../router/useRouter'
import { notifyGuideEvidence } from '../guide/guide-api'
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
      <span className="mentor-role">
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
  const { location, navigate } = useRouter()
  const history = useDisclosure()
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
  const [usageRevision, setUsageRevision] = useState(0)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [sendError, setSendError] = useState('')
  const [limit, setLimit] = useState<{ key: string; resetAt: string | null } | null>(null)
  const [notice, setNotice] = useState('')
  const [sending, setSending] = useState(false)
  const [streaming, setStreaming] = useState('')
  const [atEnd, setAtEnd] = useState(true)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const followRef = useRef(true)
  const [historyAttempt, setHistoryAttempt] = useState(0)
  const [saveMessage, setSaveMessage] = useState<ChatMessage | null>(null)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    ensureLoaded()
  }, [ensureLoaded])

  const mentorId = chatList?.mentor_chat.id
  useEffect(() => {
    if (mentorId) notifyGuideEvidence()
  }, [mentorId])

  const lastHandledQuery = useRef<{ list: typeof chatList; search: string } | null>(null)
  useEffect(() => {
    if (!chatList || sending) return
    const search = location.search
    if (lastHandledQuery.current?.list === chatList && lastHandledQuery.current.search === search) return
    lastHandledQuery.current = { list: chatList, search }
    const id = new URLSearchParams(search).get('chat')
    const requested = chatList.chats.find(chat => chat.id === id)?.id ?? chatList.mentor_chat.id
    if (requested === activeChatId) return
    setMessages([])
    setHistoryError('')
    setSendError('')
    setLimit(null)
    setHistoryLoading(true)
    setActiveChatId(requested)
  }, [activeChatId, chatList, location.search, sending])

  useEffect(() => {
    const controller = new AbortController()
    getUsage(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setUsage(result)
      })
      .catch(() => {
        // Keep the last known budget when refreshing temporarily fails.
      })
    return () => controller.abort()
  }, [usageRevision])

  useEffect(() => {
    if (!activeChatId) return
    followRef.current = true
    setAtEnd(true)
    setHistoryLoading(true)
    setHistoryError('')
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

  useLayoutEffect(() => {
    const node = logRef.current
    if (node && followRef.current) node.scrollTop = node.scrollHeight
  }, [messages, streaming, sending, historyLoading, sendError])

  useEffect(() => {
    const node = logRef.current
    if (!node || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (followRef.current) node.scrollTop = node.scrollHeight
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [loading, chatList])

  async function submit() {
    const content = draft.trim()
    if (!content || !activeChatId || sending || historyLoading || historyError) return
    followRef.current = true
    setAtEnd(true)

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
      if (activeChatId === mentorId) notifyGuideEvidence()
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
      setUsageRevision((revision) => revision + 1)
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
  const tabs = [
    { id: mentor.id, label: t(mentor.name_key) },
    ...chatList.chats.map((chat) => ({
      id: chat.id,
      label: chat.name ?? t('chat.untitled'),
    })),
  ]
  const activeChat = chatList.chats.find((chat) => chat.id === activeChatId)
  const activeLabel = activeChat ? activeChat.name ?? t('chat.untitled') : t(mentor.name_key)
  const readOnly = activeChat?.status === 'archived'
  const starting = messages.length === 0 || (
    activeChatId === mentor.id && messages.length === 1 && messages[0]?.role === 'assistant'
  )

  return (
    <section className="mentor-desk">
      <h1 className="sr-only">{t('chat.title')}</h1>
      <header className="mentor-thread-header">
        <div className="mentor-picker" ref={history.root}>
          <button type="button" className="mentor-trigger focus-ring" {...history.toggle}
            data-guide-target={activeChatId === mentor.id ? 'mentor' : 'chat-picker'}
            aria-label={t('chat.log') + ': ' + activeLabel} title={t('chat.log')}>
            <Icon name="chat" size={20} />
            <span>{activeLabel}</span>
            <Icon name="chevronDown" size={16} />
          </button>
          <nav id={history.id} aria-label={t('chat.tabs')} className="mentor-tabs" hidden={!history.open}>
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                disabled={sending}
                aria-current={tab.id === activeChatId ? 'page' : undefined}
                onClick={() => {
                  history.close()
                  if (tab.id === activeChatId || sending) return
                  navigate(tab.id === mentor.id ? '/chat' : '/chat?chat=' + encodeURIComponent(tab.id))
                }}
                className="mentor-tab focus-ring"
              >
                <Icon name={tab.id === mentor.id ? 'star' : 'chat'} size={16} />
                <span>{tab.label}</span>
              </button>
            ))}
          </nav>
        </div>
        {usage ? <div className="mentor-budget"><LLMBudgetIndicator usage={usage} /></div> : null}
      </header>

      <div
        ref={logRef}
        onScroll={(event) => {
          const node = event.currentTarget
          const nearBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 48
          followRef.current = nearBottom
          setAtEnd(nearBottom)
        }}
        role="log"
        aria-live={sending ? 'off' : 'polite'}
        aria-relevant="additions"
        aria-label={t('chat.log')}
        tabIndex={0}
        className="mentor-log focus-ring"
        data-starting={starting && !sending && !historyError && !historyLoading}
      >
        {historyLoading ? (
          <p role="status">{t('common.states.loading')}</p>
        ) : starting && !sending && !historyError ? (
          <div className="mentor-welcome">
            <div className="mentor-emblem" aria-hidden="true">
              <svg className="mentor-orbit" viewBox="0 0 240 120" fill="none">
                <g transform="rotate(-18 120 60)">
                  <ellipse cx="120" cy="60" rx="112" ry="46" />
                  <ellipse cx="120" cy="60" rx="96" ry="38" strokeDasharray="2 5" />
                  <ellipse cx="120" cy="60" rx="78" ry="31" />
                  <circle cx="8" cy="60" r="3" />
                  <circle className="mentor-satellite" cx="232" cy="60" r="4" />
                </g>
              </svg>
              <BrandLogo showName={false} size="lg" />
            </div>
            <h2>{t('chat.empty.title')}</h2>
            {!messages.length && <p>{t('chat.empty.body')}</p>}
          </div>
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
          <p className="mentor-thinking type-caption text-ink-muted">
            {t('chat.states.sending')}
          </p>
        ) : null}
      </div>

      <div className="mentor-notices">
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
      </div>
      <div className="mentor-compose-zone">
        <span className="sr-only" role="status">{sending ? t('chat.states.sending') : ''}</span>
        {!atEnd ? (
          <button type="button" className="mentor-latest focus-ring" onClick={() => {
            const node = logRef.current
            followRef.current = true
            setAtEnd(true)
            if (node) node.scrollTop = node.scrollHeight
          }}>{t('chat.studio.latest')} ↓</button>
        ) : null}
        {readOnly ? (
          <p role="status" className="type-body-sm text-ink-muted">{t('chat.readonly')}</p>
        ) : (
          <>
            {starting && !historyLoading && !historyError && !sending && !draft.trim() ? (
              <div className="mentor-suggestions" role="group" aria-label={t('chat.studio.suggestions')}>
                {([
                  ['topic', 'notes'],
                  ['plan', 'plan'],
                  ['quiz', 'knowledgeCheck'],
                ] as const).map(([key, icon]) => (
                  <button type="button" key={key} className="mentor-suggestion focus-ring" onClick={() => {
                    setDraft(t(`chat.studio.${key}Prompt`))
                    inputRef.current?.focus()
                  }}>
                    <Icon name={icon} size={16} />
                    {t(`chat.studio.${key}`)}
                    <span aria-hidden="true">↗</span>
                  </button>
                ))}
              </div>
            ) : null}
            <form onSubmit={handleSubmit} className="mentor-composer">
              <label htmlFor={inputId} className="sr-only">
                {t('chat.input.label')}
              </label>
              <textarea
                data-guide-target={activeChatId === mentor.id ? 'message' : undefined}
                id={inputId}
                ref={inputRef}
                value={draft}
                rows={1}
                placeholder={t('chat.input.placeholder')}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={handleKeyDown}
                readOnly={sending}
                aria-describedby={`${inputId}-hint`}
                className="mentor-input"
              />
              <div className="mentor-composer-footer">
                <span className="type-caption text-ink-muted" id={`${inputId}-hint`}>{t('chat.input.hint')}</span>
                <Button
                  type="submit"
                  loading={sending}
                  disabled={!draft.trim() || historyLoading || !!historyError}
                >
                  <span className="mentor-send-label">{t('chat.input.send')}</span>
                  <Icon name="send" size={20} />
                </Button>
              </div>
            </form>
          </>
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
