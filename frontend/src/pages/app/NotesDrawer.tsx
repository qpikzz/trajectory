import { useEffect, useState } from 'react'
import { MobileNavDrawer } from '../../components/app/MobileNavDrawer'
import { StorageTree } from '../../components/app/StorageTree'
import { Button, Input } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { notePath } from './note-path'
import { searchNotes, storageErrorKey, type NoteSearchItem } from './storage-api'

export interface NotesDrawerProps {
  open: boolean
  onClose: () => void
  activePath: string
  refreshKey: number
  onOpenTab: (path: string) => boolean
}

export function NotesDrawer({ open, onClose, activePath, refreshKey, onOpenTab }: NotesDrawerProps) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<NoteSearchItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const normalized = query.trim()

  useEffect(() => {
    if (normalized.length < 2) {
      setItems([])
      setError('')
      setLoading(false)
      return
    }
    const controller = new AbortController()
    setLoading(true)
    setError('')
    const timer = window.setTimeout(() => {
      searchNotes(normalized, controller.signal).then((result) => {
        if (!controller.signal.aborted) setItems(Array.isArray(result.items) ? result.items : [])
      }, (failure: unknown) => {
        if (!controller.signal.aborted) {
          setItems([])
          setError(storageErrorKey(failure))
        }
      }).finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [normalized, attempt])

  function openNote(id: string) {
    if (onOpenTab(notePath(id))) onClose()
  }

  return (
    <MobileNavDrawer open={open} onClose={onClose} label={t('notes.drawer.title')}>
      <div className="flex h-full flex-col gap-3 overflow-y-auto p-4 pt-14">
        <Input label={t('notes.search.label')} type="search" value={query}
          placeholder={t('notes.search.placeholder')}
          onChange={(event) => setQuery(event.target.value)} />
        {normalized.length < 2 ? (
          <>
            <p className="type-caption text-ink-muted">{t('notes.search.hint')}</p>
            <StorageTree activePath={activePath} onNavigate={(path) => {
              if (onOpenTab(path)) onClose()
              return true
            }} refreshKey={refreshKey} />
          </>
        ) : loading ? (
          <p role="status" className="type-caption text-ink-muted">{t('notes.search.loading')}</p>
        ) : error ? (
          <div className="space-y-2" role="alert">
            <p className="type-caption text-error">{t(error)}</p>
            <Button size="sm" variant="ghost" onClick={() => setAttempt((value) => value + 1)}>
              {t('notes.search.retry')}
            </Button>
          </div>
        ) : items.length ? (
          <ul className="space-y-1">
            {items.map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => openNote(item.id)}
                  className="focus-ring flex min-h-11 w-full flex-col items-start rounded-sm px-2 py-1 text-left hover:bg-teal-100 hover:text-teal-500">
                  <span className="truncate type-body-sm text-ink">{item.title}</span>
                  {item.snippet ? (
                    <span className="line-clamp-2 type-caption text-ink-muted">{item.snippet}</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="type-caption text-ink-muted">{t('notes.search.empty')}</p>
        )}
      </div>
    </MobileNavDrawer>
  )
}
