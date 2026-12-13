import { useEffect, useId, useRef, useState, type MouseEvent } from 'react'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { searchApp, type SearchHit, type SearchKind } from '../../search/omnisearch'
import { Icon, type IconName } from '../ui/Icon'

interface SearchPanelProps {
  onNavigate: (path: string) => boolean
  onAfterNavigate?: () => void
  showLabel?: boolean
}

const groupKeys: Record<SearchKind, string> = {
  catalog: 'app.sidebar.search.catalog',
  note: 'app.sidebar.search.notes',
  chat: 'app.sidebar.search.chats',
}

const kindIcons: Record<SearchKind, IconName> = {
  catalog: 'home',
  note: 'notes',
  chat: 'chat',
}

function handleResult(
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

export function SearchPanel({ onNavigate, onAfterNavigate, showLabel = true }: SearchPanelProps) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<SearchHit[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const inputId = useId()

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    const value = query.trim()
    if (value.length < 2) {
      setHits([])
      setLoading(false)
      setError(false)
      return
    }

    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setLoading(true)
      setError(false)
      searchApp(value, t, controller.signal)
        .then((next) => {
          if (!controller.signal.aborted) setHits(next)
        })
        .catch(() => {
          if (!controller.signal.aborted) setError(true)
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false)
        })
    }, 250)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, t])

  const groups = (['catalog', 'note', 'chat'] as const)
    .map((kind) => ({ kind, items: hits.filter((hit) => hit.kind === kind) }))
    .filter((group) => group.items.length > 0)

  return (
    <div className="flex min-h-0 flex-col gap-2">
      {showLabel ? (
        <label htmlFor={inputId} className="px-1 type-caption text-ink-muted">
          {t('app.sidebar.search.label')}
        </label>
      ) : null}
      <div className="relative">
        <Icon
          name="search"
          size={16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
        />
        <input
          ref={inputRef}
          id={inputId}
          type="search"
          aria-label={t('app.sidebar.search.label')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('app.sidebar.search.placeholder')}
          className="focus-ring min-h-11 w-full rounded-sm border border-border-subtle bg-surface py-2 pl-10 pr-3 type-body-sm text-ink placeholder:text-ink-muted"
        />
      </div>

      {query.trim().length < 2 ? (
        <p className="px-1 type-caption text-ink-muted">{t('app.sidebar.search.hint')}</p>
      ) : loading ? (
        <p role="status" className="px-1 type-caption text-ink-muted">
          {t('app.sidebar.search.loading')}
        </p>
      ) : error ? (
        <p role="alert" className="px-1 type-caption text-ink-muted">
          {t('app.sidebar.search.error')}
        </p>
      ) : groups.length ? (
        <div className="flex flex-col gap-3 overflow-y-auto">
          {groups.map((group) => (
            <section key={group.kind} aria-label={t(groupKeys[group.kind])}>
              <h3 className="px-1 pb-1 type-caption text-ink-muted">
                {t(groupKeys[group.kind])}
              </h3>
              <ul className="space-y-0.5">
                {group.items.map((hit) => (
                  <li key={hit.id}>
                    <a
                      href={hit.path}
                      onClick={(event) => handleResult(event, hit.path, onNavigate, onAfterNavigate)}
                      className={cn(
                        'focus-ring flex min-h-11 items-start gap-2 rounded-sm px-2 py-2',
                        'text-ink-2 hover:bg-teal-100 hover:text-teal-500',
                      )}
                    >
                      <Icon name={kindIcons[hit.kind]} size={16} className="mt-1 shrink-0" />
                      <span className="min-w-0">
                        <span className="block truncate type-body-sm font-medium">{hit.title}</span>
                        {hit.subtitle ? (
                          <span className="line-clamp-2 type-caption text-ink-muted">{hit.subtitle}</span>
                        ) : null}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <p className="px-1 type-caption text-ink-muted">{t('app.sidebar.search.empty')}</p>
      )}
    </div>
  )
}
