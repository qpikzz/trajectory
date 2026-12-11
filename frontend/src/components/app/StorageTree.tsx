import { useEffect, useState, type MouseEvent } from 'react'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { notePath } from '../../pages/app/note-path'
import { getStorageNodes, type StorageNode } from '../../pages/storage/api'
import { Icon } from '../ui/Icon'

interface StorageTreeProps {
  activePath: string
  onNavigate: (path: string) => boolean
  onAfterNavigate?: () => void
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
  refreshKey = 0,
}: TreeLevelProps) {
  const { t } = useI18n()
  const [nodes, setNodes] = useState<StorageNode[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [attempt, setAttempt] = useState(0)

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
    <ul role={depth === 0 ? 'tree' : 'group'} className="space-y-0.5">
      {nodes.map((node) => {
        const isFolder = node.kind === 'folder'
        const isOpen = expanded.has(node.id)
        const name = node.name ?? t(node.name_key ?? 'storage.system.my_data')
        const path = node.kind === 'note' && node.note_id ? notePath(node.note_id) : '/storage'
        const active = node.kind === 'note' && Boolean(node.note_id) && activePath === path
        return (
          <li key={node.id} role="none">
            <div
              className={cn(
                'flex min-h-9 items-center gap-1 rounded-sm pe-1',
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
                  name={isFolder ? 'folder' : node.kind === 'document' ? 'fileText' : 'notes'}
                  size={16}
                  className="shrink-0"
                />
                <span className="truncate">{name}</span>
              </a>
            </div>
            {isFolder && isOpen ? (
              <TreeLevel
                parentId={node.id}
                depth={depth + 1}
                activePath={activePath}
                onNavigate={onNavigate}
                onAfterNavigate={onAfterNavigate}
                refreshKey={refreshKey}
              />
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

export function StorageTree({ activePath, onNavigate, onAfterNavigate, refreshKey }: StorageTreeProps) {
  return (
    <TreeLevel
      depth={0}
      activePath={activePath}
      onNavigate={onNavigate}
      onAfterNavigate={onAfterNavigate}
      refreshKey={refreshKey}
    />
  )
}
