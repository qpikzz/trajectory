import { useEffect, useState, type MouseEvent } from 'react'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { useRouter } from '../../router/useRouter'
import {
  archiveChat,
  chatErrorKey,
  type ChatSummary,
} from '../../pages/chat/chat-api'
import { ChatsProvider, useChats, useOptionalChats } from '../../pages/chat/ChatsProvider'
import { NewChatDialog } from '../../pages/chat/NewChatDialog'
import { RenameChatDialog } from '../../pages/chat/RenameChatDialog'
import { Button, Icon, Modal } from '../ui'

interface ChatsPanelProps {
  activePath: string
  onNavigate: (path: string) => boolean
  onAfterNavigate?: () => void
}

interface ChatRowProps {
  path: string
  label: string
  active: boolean
  primary?: boolean
  archived?: boolean
  messageCount?: number
  onLinkClick: (event: MouseEvent<HTMLAnchorElement>, path: string) => void
  onRename?: () => void
  onArchive?: () => void
}

function ChatRow({
  path,
  label,
  active,
  primary = false,
  archived = false,
  messageCount,
  onLinkClick,
  onRename,
  onArchive,
}: ChatRowProps) {
  const { t } = useI18n()
  return (
    <li
      className={cn(
        'flex items-center gap-0.5 rounded-sm',
        active ? 'bg-teal-100' : 'hover:bg-teal-100',
      )}
    >
      <a
        href={path}
        onClick={(event) => onLinkClick(event, path)}
        aria-current={active ? 'page' : undefined}
        title={label}
        className={cn(
          'focus-ring motion-standard flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-sm px-3',
          primary ? 'type-button' : 'type-body-sm',
          active ? 'font-medium text-teal-500' : 'text-ink-2 hover:text-teal-500',
        )}
      >
        <Icon name={archived ? 'archive' : 'chat'} size={primary ? 20 : 16} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {typeof messageCount === 'number' && messageCount > 0 ? (
          <span className="shrink-0 type-caption text-ink-muted">{messageCount}</span>
        ) : null}
      </a>
      {onRename ? (
        <button
          type="button"
          aria-label={t('chat.list.rename', { name: label })}
          title={t('chat.list.rename', { name: label })}
          onClick={onRename}
          className="focus-ring motion-standard flex min-h-11 min-w-9 shrink-0 items-center justify-center rounded-sm text-ink-2 hover:bg-teal-100 hover:text-teal-500"
        >
          <Icon name="edit" size={16} />
        </button>
      ) : null}
      {onArchive ? (
        <button
          type="button"
          aria-label={t('chat.list.archive', { name: label })}
          title={t('chat.list.archive', { name: label })}
          onClick={onArchive}
          className="focus-ring motion-standard flex min-h-11 min-w-9 shrink-0 items-center justify-center rounded-sm text-ink-2 hover:bg-teal-100 hover:text-teal-500"
        >
          <Icon name="archive" size={16} />
        </button>
      ) : null}
    </li>
  )
}

export function ChatsPanel(props: ChatsPanelProps) {
  const context = useOptionalChats()
  if (!context) {
    return (
      <ChatsProvider>
        <ChatsPanelContent {...props} />
      </ChatsProvider>
    )
  }
  return <ChatsPanelContent {...props} />
}

function ChatsPanelContent({ activePath, onNavigate, onAfterNavigate }: ChatsPanelProps) {
  const { t } = useI18n()
  const { location } = useRouter()
  const {
    data,
    loading,
    error,
    ensureLoaded,
    reload,
    addChat,
    updateChat,
  } = useChats()
  const [newChatOpen, setNewChatOpen] = useState(false)
  const [renameTarget, setRenameTarget] = useState<ChatSummary | null>(null)
  const [archiveTarget, setArchiveTarget] = useState<ChatSummary | null>(null)
  const [archiveError, setArchiveError] = useState('')
  const [archiveBusy, setArchiveBusy] = useState(false)

  useEffect(() => {
    ensureLoaded()
  }, [ensureLoaded])

  function handleLinkClick(event: MouseEvent<HTMLAnchorElement>, path: string) {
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

  function openPath(path: string) {
    if (onNavigate(path)) onAfterNavigate?.()
  }

  function handleCreated(created: ChatSummary) {
    addChat(created)
    openPath(`/chat?chat=${encodeURIComponent(created.id)}`)
  }

  function handleRenamed(updated: ChatSummary) {
    updateChat(updated)
  }

  async function confirmArchive() {
    if (!archiveTarget || archiveBusy) return
    setArchiveBusy(true)
    setArchiveError('')
    try {
      const result = await archiveChat(archiveTarget.id)
      updateChat({ ...archiveTarget, status: result.status })
      const requested = new URLSearchParams(location.search).get('chat')
      if (data && requested === archiveTarget.id && activePath.startsWith('/chat')) {
        openPath(`/chat?chat=${encodeURIComponent(data.mentor_chat.id)}`)
      }
      setArchiveTarget(null)
    } catch (failure) {
      setArchiveError(chatErrorKey(failure))
    } finally {
      setArchiveBusy(false)
    }
  }

  if (loading) {
    return (
      <p role="status" className="px-2 py-2 type-caption text-ink-muted">
        {t('app.sidebar.chats.loading')}
      </p>
    )
  }

  if (error || !data) {
    return (
      <div className="px-2 py-2">
        <p role="alert" className="type-caption text-ink-muted">
          {t(error || 'app.sidebar.chats.error')}
        </p>
        <Button
          size="sm"
          variant="ghost"
          className="mt-1"
          onClick={reload}
        >
          {t('app.sidebar.chats.retry')}
        </Button>
      </div>
    )
  }

  const requested = new URLSearchParams(location.search).get('chat')
  const activeId = requested ?? data.mentor_chat.id
  const activeChats = data.chats.filter((chat) => chat.status !== 'archived')
  const archivedChats = data.chats.filter((chat) => chat.status === 'archived')

  return (
    <div className="flex flex-col gap-2">
      <Button
        size="sm"
        variant="secondary"
        className="w-full"
        leadingIcon={<Icon name="plus" size={16} />}
        onClick={() => setNewChatOpen(true)}
      >
        {t('chat.list.new')}
      </Button>

      <nav aria-label={t('chat.list.label')} className="flex flex-col gap-1">
        <ul className="flex flex-col gap-0.5">
          <ChatRow
            path="/chat"
            label={t(data.mentor_chat.name_key)}
            active={activeId === data.mentor_chat.id}
            primary
            onLinkClick={handleLinkClick}
          />
          {activeChats.map((chat) => {
            const label = chat.name ?? t('chat.untitled')
            return (
              <ChatRow
                key={chat.id}
                path={`/chat?chat=${encodeURIComponent(chat.id)}`}
                label={label}
                active={activeId === chat.id}
                messageCount={chat.message_count}
                onLinkClick={handleLinkClick}
                onRename={() => setRenameTarget(chat)}
                onArchive={() => {
                  setArchiveError('')
                  setArchiveTarget(chat)
                }}
              />
            )
          })}
        </ul>

        {archivedChats.length ? (
          <section className="mt-2 flex flex-col gap-0.5 border-t border-border-subtle pt-2">
            <h3 className="px-2 pb-1 type-caption font-medium text-ink-muted">
              {t('chat.list.archivedTitle')}
            </h3>
            <ul className="flex flex-col gap-0.5">
              {archivedChats.map((chat) => {
                const label = chat.name ?? t('chat.untitled')
                return (
                  <ChatRow
                    key={chat.id}
                    path={`/chat?chat=${encodeURIComponent(chat.id)}`}
                    label={label}
                    active={activeId === chat.id}
                    archived
                    onLinkClick={handleLinkClick}
                    onRename={() => setRenameTarget(chat)}
                  />
                )
              })}
            </ul>
          </section>
        ) : null}
      </nav>

      {!activeChats.length && !archivedChats.length ? (
        <p className="px-2 py-1 type-caption text-ink-muted">
          {t('app.sidebar.chats.empty')}
        </p>
      ) : null}

      <NewChatDialog
        open={newChatOpen}
        onClose={() => setNewChatOpen(false)}
        onCreated={handleCreated}
      />

      <RenameChatDialog
        open={renameTarget !== null}
        chat={renameTarget}
        onClose={() => setRenameTarget(null)}
        onRenamed={handleRenamed}
      />

      <Modal
        open={archiveTarget !== null}
        onClose={() => {
          if (!archiveBusy) setArchiveTarget(null)
        }}
        title={t('chat.archive.title')}
        footer={
          <>
            <Button
              variant="ghost"
              disabled={archiveBusy}
              onClick={() => setArchiveTarget(null)}
            >
              {t('chat.archive.cancel')}
            </Button>
            <Button
              variant="destructive"
              loading={archiveBusy}
              onClick={() => void confirmArchive()}
            >
              {t('chat.archive.submit')}
            </Button>
          </>
        }
      >
        <p>
          {t('chat.archive.body', {
            name: archiveTarget?.name ?? t('chat.untitled'),
          })}
        </p>
        {archiveError ? (
          <p role="alert" className="mt-3 type-body-sm text-error">{t(archiveError)}</p>
        ) : null}
      </Modal>
    </div>
  )
}
