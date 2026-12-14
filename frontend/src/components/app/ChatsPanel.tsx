import { useEffect, useState, type MouseEvent } from 'react'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { useRouter } from '../../router/useRouter'
import { listChats, type ChatList } from '../../pages/chat/chat-api'
import { Icon } from '../ui/Icon'

interface ChatsPanelProps {
  activePath: string
  onNavigate: (path: string) => boolean
  onAfterNavigate?: () => void
}

function handleLink(
  event: MouseEvent<HTMLAnchorElement>,
  path: string,
  onNavigate: (path: string) => boolean,
  onAfterNavigate?: () => void,
) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return
  }
  event.preventDefault()
  if (onNavigate(path)) onAfterNavigate?.()
}

export function ChatsPanel({ activePath, onNavigate, onAfterNavigate }: ChatsPanelProps) {
  const { t } = useI18n()
  const { location } = useRouter()
  const [data, setData] = useState<ChatList | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(false)
    listChats(controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setData(next)
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [revision])

  if (loading) {
    return (
      <p role="status" className="px-2 py-2 type-caption text-ink-muted">
        {t('app.sidebar.chats.loading')}
      </p>
    )
  }

  if (error) {
    return (
      <div className="px-2 py-2">
        <p className="type-caption text-ink-muted">{t('app.sidebar.chats.error')}</p>
        <button
          type="button"
          onClick={() => setRevision((value) => value + 1)}
          className="focus-ring mt-1 min-h-11 rounded-sm px-2 type-caption text-teal-500 hover:bg-teal-100"
        >
          {t('app.sidebar.chats.retry')}
        </button>
      </div>
    )
  }

  const chats = data?.chats ?? []
  const requested = new URLSearchParams(location.search).get('chat')
  const activeChat = chats.find(chat => chat.id === requested)
  const mentorActive = activePath === '/chat' && !activeChat
  return (
    <div className="flex flex-col gap-1">
      {data ? (
        <a
          href="/chat"
          onClick={(event) => handleLink(event, '/chat', onNavigate, onAfterNavigate)}
          aria-current={mentorActive ? 'page' : undefined}
          className={cn(
            'focus-ring motion-standard flex min-h-11 items-center gap-3 rounded-sm px-3 type-button',
            mentorActive
              ? 'bg-teal-100 text-teal-500'
              : 'text-ink-2 hover:bg-teal-100 hover:text-teal-500',
          )}
        >
          <Icon name="chat" size={20} />
          <span className="truncate">{t(data.mentor_chat.name_key)}</span>
        </a>
      ) : null}
      {chats.map((chat) => {
        const path = `/chat?chat=${encodeURIComponent(chat.id)}`
        const active = activePath === '/chat' && chat.id === activeChat?.id
        return (
          <a
            key={chat.id}
            href={path}
            onClick={(event) => handleLink(event, path, onNavigate, onAfterNavigate)}
            aria-current={active ? 'page' : undefined}
            title={chat.name ?? t('chat.untitled')}
            className={cn(
              'focus-ring motion-standard flex min-h-11 items-center gap-3 rounded-sm px-3 type-body-sm',
              active
                ? 'bg-teal-100 text-teal-500'
                : 'text-ink-2 hover:bg-teal-100 hover:text-teal-500',
            )}
          >
            <Icon name="chat" size={16} />
            <span className="min-w-0 flex-1 truncate">{chat.name ?? t('chat.untitled')}</span>
            {typeof chat.message_count === 'number' ? (
              <span className="shrink-0 type-caption text-ink-muted">{chat.message_count}</span>
            ) : null}
          </a>
        )
      })}
      {!chats.length ? (
        <p className="px-2 py-2 type-caption text-ink-muted">{t('app.sidebar.chats.empty')}</p>
      ) : null}
    </div>
  )
}
