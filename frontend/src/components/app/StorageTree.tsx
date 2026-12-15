import { useEffect, useState, type MouseEvent } from 'react'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { notePath } from '../../pages/app/note-path'
import { getNote, storageErrorKey, updateNote } from '../../pages/app/storage-api'
import { fileIconName } from '../../pages/storage/file-icons'
import { deleteNode, getStorageNodes, renameNode, type StorageNode } from '../../pages/storage/api'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Input } from '../ui/Input'
import { Modal } from '../ui/Modal'

interface StorageTreeProps {
  activePath: string
  onNavigate: (path: string) => boolean
  onAfterNavigate?: () => void
  onStorageChange?: (update?: { noteId: string; title: string }) => void
  refreshKey?: number
}

interface TreeLevelProps extends StorageTreeProps {
  parentId?: string
  depth: number
}

function handleLink(
  event: MouseEvent<HTMLElement>,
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

function TreeLevel({
  parentId,
  depth,
  activePath,
  onNavigate,
  onAfterNavigate,
  onStorageChange,
  refreshKey = 0,
}: TreeLevelProps) {
  const { t } = useI18n()
  const [nodes, setNodes] = useState<StorageNode[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [attempt, setAttempt] = useState(0)
  const [menuId, setMenuId] = useState('')
  const [pendingDelete, setPendingDelete] = useState<StorageNode | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [pendingRename, setPendingRename] = useState<StorageNode | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [renameError, setRenameError] = useState('')
  const [renaming, setRenaming] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(false)
    getStorageNodes(parentId, controller.signal)
      .then(({ nodes: next }) => {
        if (!controller.signal.aborted) setNodes(Array.isArray(next) ? next : [])
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [parentId, attempt, refreshKey])

  const nodeLabel = (node: StorageNode) =>
    node.name ?? t(node.name_key ?? 'storage.system.my_data')

  async function confirmDelete() {
    if (!pendingDelete || deleting) return
    setDeleting(true)
    setDeleteError('')
    try {
      await deleteNode(pendingDelete.id)
      setNodes((previous) => previous.filter((node) => node.id !== pendingDelete.id))
      setPendingDelete(null)
      onStorageChange?.()
    } catch (failure) {
      setDeleteError(storageErrorKey(failure))
    } finally {
      setDeleting(false)
    }
  }

  function startRename(node: StorageNode) {
    setMenuId('')
    setRenameValue(nodeLabel(node))
    setRenameError('')
    setPendingRename(node)
  }

  async function confirmRename() {
    if (!pendingRename || renaming) return
    const value = renameValue.trim()
    if (!value) {
      setRenameError('storage.errors.name')
      return
    }
    setRenaming(true)
    setRenameError('')
    try {
      if (pendingRename.kind === 'note' && pendingRename.note_id) {
        const note = await getNote(pendingRename.note_id)
        await updateNote(note.id, note.etag, { title: value })
      } else {
        await renameNode(pendingRename, value)
      }
      const noteId = pendingRename.note_id
      setNodes((previous) => previous.map((node) =>
        node.id === pendingRename.id ? { ...node, name: value } : node))
      setPendingRename(null)
      if (noteId) onStorageChange?.({ noteId, title: value })
      else onStorageChange?.()
    } catch (failure) {
      setRenameError(storageErrorKey(failure))
    } finally {
      setRenaming(false)
    }
  }

  if (loading) {
    return (
      <p className="px-2 py-1 type-caption text-ink-muted" role="status">
        {t('app.sidebar.storage.loading')}
      </p>
    )
  }

  if (error) {
    return (
      <div className="px-2 py-1">
        <p className="type-caption text-ink-muted">{t('app.sidebar.storage.error')}</p>
        <button
          type="button"
          onClick={() => setAttempt((value) => value + 1)}
          className="focus-ring mt-1 min-h-11 rounded-sm px-2 type-caption text-teal-500 hover:bg-teal-100"
        >
          {t('app.sidebar.storage.retry')}
        </button>
      </div>
    )
  }

  if (!nodes.length && depth === 0) {
    return <p className="px-2 py-1 type-caption text-ink-muted">{t('app.sidebar.storage.empty')}</p>
  }

  return (
    <>
      <ul role={depth === 0 ? 'tree' : 'group'} className="space-y-0.5">
        {nodes.map((node) => {
        const isFolder = node.kind === 'folder'
        const isOpen = expanded.has(node.id)
        const name = nodeLabel(node)
        const path = node.kind === 'note' && node.note_id ? notePath(node.note_id) : '/storage'
        const active = node.kind === 'note' && Boolean(node.note_id) && activePath === path
        const canManage = !node.is_system
        return (
          <li key={node.id} role="none" className="relative">
            <div
              className={cn(
                'group flex min-h-9 items-center gap-1 rounded-sm pe-1',
                active ? 'bg-teal-100 text-teal-500' : 'text-ink-2 hover:bg-teal-100 hover:text-teal-500',
              )}
              style={{ paddingInlineStart: `${depth * 12 + 4}px` }}
            >
              {isFolder ? (
                <button
                  type="button"
                  aria-label={t(isOpen ? 'app.sidebar.storage.collapse' : 'app.sidebar.storage.expand')}
                  aria-expanded={isOpen}
                  onClick={() => setExpanded((previous) => {
                    const next = new Set(previous)
                    if (next.has(node.id)) next.delete(node.id)
                    else next.add(node.id)
                    return next
                  })}
                  className="focus-ring flex size-7 shrink-0 items-center justify-center rounded-sm"
                >
                  <Icon name={isOpen ? 'chevronDown' : 'chevronRight'} size={16} />
                </button>
              ) : (
                <span className="size-7 shrink-0" aria-hidden="true" />
              )}
              <a
                href={path}
                onClick={(event) => handleLink(event, path, onNavigate, onAfterNavigate)}
                onDoubleClick={isFolder ? () => {
                  setExpanded((previous) => new Set(previous).add(node.id))
                } : undefined}
                title={name}
                className="focus-ring flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-sm px-1 type-body-sm"
              >
                <Icon
                  name={fileIconName(node.icon, node.kind)}
                  size={16}
                  className="shrink-0"
                />
                <span className="truncate">{name}</span>
              </a>
              {canManage ? (
                <button
                  type="button"
                  aria-label={t('app.sidebar.storage.actionsFor', { name })}
                  aria-haspopup="menu"
                  aria-expanded={menuId === node.id}
                  onClick={() => setMenuId(menuId === node.id ? '' : node.id)}
                  className={cn(
                    'focus-ring flex size-7 shrink-0 items-center justify-center rounded-sm text-ink-muted hover:bg-surface hover:text-ink',
                    menuId === node.id
                      ? 'opacity-100'
                      : 'opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100',
                  )}
                >
                  <Icon name="more" size={16} />
                </button>
              ) : null}
            </div>
            {menuId === node.id ? (
              <>
                <button
                  type="button"
                  aria-hidden="true"
                  tabIndex={-1}
                  className="fixed inset-0 z-10 cursor-default"
                  onClick={() => setMenuId('')}
                />
                <div
                  role="menu"
                  aria-label={t('app.sidebar.storage.actions')}
                  className="absolute right-1 top-full z-20 mt-1 w-40 rounded-sm border border-border bg-surface p-1 shadow-2"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => startRename(node)}
                    className="focus-ring flex min-h-9 w-full items-center rounded-sm px-2 text-left type-body-sm text-ink hover:bg-bg-raised"
                  >
                    {t('storage.rename')}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuId('')
                      setDeleteError('')
                      setPendingDelete(node)
                    }}
                    className="focus-ring flex min-h-9 w-full items-center rounded-sm px-2 text-left type-body-sm text-error hover:bg-bg-raised"
                  >
                    {t('storage.remove')}
                  </button>
                </div>
              </>
            ) : null}
            {isFolder && isOpen ? (
              <TreeLevel
                parentId={node.id}
                depth={depth + 1}
                activePath={activePath}
                onNavigate={onNavigate}
                onAfterNavigate={onAfterNavigate}
                onStorageChange={onStorageChange}
                refreshKey={refreshKey}
              />
            ) : null}
          </li>
        )
      })}
      </ul>
      <Modal
        open={Boolean(pendingRename)}
        onClose={() => { if (!renaming) setPendingRename(null) }}
        title={t('storage.dialog.rename')}
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            void confirmRename()
          }}
        >
          <Input
            label={t('storage.name')}
            value={renameValue}
            autoFocus
            onChange={(event) => setRenameValue(event.target.value)}
          />
          {renameError ? <p role="alert" className="type-body-sm text-error">{t(renameError)}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={renaming}>{t('storage.confirm')}</Button>
            <Button type="button" variant="ghost" disabled={renaming} onClick={() => setPendingRename(null)}>
              {t('storage.cancel')}
            </Button>
          </div>
        </form>
      </Modal>
      <Modal open={Boolean(pendingDelete)} onClose={() => { if (!deleting) setPendingDelete(null) }} title={t('storage.dialog.remove')}>
        <div className="space-y-4">
          <p>{t('storage.confirmRemove', {
            name: pendingDelete ? nodeLabel(pendingDelete) : '',
          })}</p>
          {deleteError ? <p role="alert" className="type-body-sm text-error">{t(deleteError)}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button variant="destructive" loading={deleting} onClick={() => void confirmDelete()}>{t('storage.remove')}</Button>
            <Button variant="ghost" disabled={deleting} onClick={() => setPendingDelete(null)}>{t('storage.cancel')}</Button>
          </div>
        </div>
      </Modal>
    </>
  )
}

export function StorageTree({ activePath, onNavigate, onAfterNavigate, onStorageChange, refreshKey }: StorageTreeProps) {
  return (
    <TreeLevel
      depth={0}
      activePath={activePath}
      onNavigate={onNavigate}
      onAfterNavigate={onAfterNavigate}
      onStorageChange={onStorageChange}
      refreshKey={refreshKey}
    />
  )
}
