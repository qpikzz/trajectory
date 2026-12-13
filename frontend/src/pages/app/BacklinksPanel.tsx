import { useEffect, useId, useState } from 'react'
import { Button } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { getBacklinks, storageErrorKey, type Backlink } from './storage-api'

export interface BacklinksPanelProps {
  noteId: string
  refreshKey: number
  active?: boolean
  onOpen: (noteId: string) => void
}

export function BacklinksPanel({ noteId, refreshKey, active = true, onOpen }: BacklinksPanelProps) {
  const { t } = useI18n()
  const titleId = useId()
  const [links, setLinks] = useState<Backlink[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    setLoading(true)
    setError('')
    getBacklinks(noteId, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      setLinks(Array.isArray(result.links) ? result.links : [])
    }, (failure: unknown) => {
      if (controller.signal.aborted) return
      setLinks([])
      setError(storageErrorKey(failure))
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [noteId, refreshKey, attempt, active])

  return (
    <section aria-labelledby={titleId} className="rounded-md border border-border-subtle bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={titleId} className="type-title">{t('notes.backlinks.title')}</h2>
        <Button size="sm" variant="ghost" disabled={loading}
          onClick={() => setAttempt((value) => value + 1)}>
          {t('notes.backlinks.refresh')}
        </Button>
      </div>
      {loading ? (
        <p role="status" className="mt-2 type-caption text-ink-muted">{t('common.states.loading')}</p>
      ) : error ? (
        <div className="mt-2 space-y-2" role="alert">
          <p className="type-caption text-error">{t(error)}</p>
          <Button size="sm" variant="ghost" onClick={() => setAttempt((value) => value + 1)}>
            {t('notes.backlinks.retry')}
          </Button>
        </div>
      ) : links.length ? (
        <ul className="mt-2 space-y-1">
          {links.map((link) => (
            <li key={link.source_note_id}>
              <button
                type="button"
                onClick={() => onOpen(link.source_note_id)}
                className="focus-ring flex min-h-11 w-full items-center rounded-sm px-2 text-left type-body-sm text-ink-2 hover:bg-teal-100 hover:text-teal-500"
              >
                {link.title}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 type-caption text-ink-muted">{t('notes.backlinks.empty')}</p>
      )}
    </section>
  )
}
