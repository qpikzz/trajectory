import { useEffect, useId, useState } from 'react'
import { Button, Modal } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { ApiError } from '../../lib/api'
import {
  getNoteVersions,
  restoreNoteVersion,
  storageErrorKey,
  type NoteVersion,
} from './storage-api'

export interface VersionHistoryProps {
  noteId: string
  etag: string
  currentVersion?: number
  refreshKey: number
  active?: boolean
  onRestored: () => void
  onReload: () => void
}

export function VersionHistory({
  noteId,
  etag,
  currentVersion,
  refreshKey,
  active = true,
  onRestored,
  onReload,
}: VersionHistoryProps) {
  const { t, locale } = useI18n()
  const titleId = useId()
  const [versions, setVersions] = useState<NoteVersion[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [pending, setPending] = useState<NoteVersion | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [conflict, setConflict] = useState(false)

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    setLoading(true)
    setError('')
    getNoteVersions(noteId, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      setVersions(Array.isArray(result.items) ? result.items : [])
    }, (failure: unknown) => {
      if (controller.signal.aborted) return
      setVersions([])
      setError(storageErrorKey(failure))
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [noteId, refreshKey, attempt, active])

  const formatDate = (value: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))

  async function restore(version: NoteVersion) {
    if (busy) return
    setBusy(true)
    setActionError('')
    setConflict(false)
    try {
      await restoreNoteVersion(noteId, version.version, etag)
      setPending(null)
      onRestored()
    } catch (failure) {
      setPending(null)
      setActionError(storageErrorKey(failure))
      setConflict(failure instanceof ApiError && failure.code === 'NOTE_VERSION_CONFLICT')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby={titleId} className="rounded-md border border-border-subtle bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={titleId} className="type-title">{t('notes.versions.title')}</h2>
        <Button size="sm" variant="ghost" disabled={loading}
          onClick={() => setAttempt((value) => value + 1)}>
          {t('notes.versions.refresh')}
        </Button>
      </div>
      {loading ? (
        <p role="status" className="mt-2 type-caption text-ink-muted">{t('common.states.loading')}</p>
      ) : error ? (
        <div className="mt-2 space-y-2" role="alert">
          <p className="type-caption text-error">{t(error)}</p>
          <Button size="sm" variant="ghost" onClick={() => setAttempt((value) => value + 1)}>
            {t('notes.versions.retry')}
          </Button>
        </div>
      ) : versions.length ? (
        <ul className="mt-2 space-y-1">
          {versions.map((version) => {
            const isCurrent = currentVersion === version.version
            return (
              <li key={version.version} className="flex flex-wrap items-center justify-between gap-2 rounded-sm px-2 py-1">
                <span className="min-w-0">
                  <span className="block type-body-sm text-ink">
                    {t('notes.versions.version', { version: version.version })}
                    {isCurrent ? <span className="ms-2 type-caption text-teal-500">{t('notes.versions.current')}</span> : null}
                  </span>
                  <span className="block type-caption text-ink-muted">
                    {t(version.editor === 'agent' ? 'notes.versions.editorAgent' : 'notes.versions.editorUser')}
                    {' · '}
                    {formatDate(version.created_at)}
                  </span>
                </span>
                {!isCurrent ? (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setPending(version)}>
                    {t('notes.versions.restore')}
                  </Button>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="mt-2 type-caption text-ink-muted">{t('notes.versions.empty')}</p>
      )}

      {actionError ? (
        <div className="mt-2 space-y-2" role="alert">
          <p className="type-caption text-error">{t(actionError)}</p>
          {conflict ? (
            <Button size="sm" variant="ghost" onClick={onReload}>{t('notes.reload')}</Button>
          ) : null}
        </div>
      ) : null}

      <Modal open={Boolean(pending)} onClose={() => { if (!busy) setPending(null) }}
        title={t('notes.versions.restoreTitle')}>
        {pending ? (
          <div className="space-y-4">
            <p>{t('notes.versions.restoreText', { version: pending.version })}</p>
            <div className="flex flex-wrap justify-end gap-3">
              <Button variant="ghost" disabled={busy} onClick={() => setPending(null)}>
                {t('notes.versions.cancel')}
              </Button>
              <Button loading={busy} onClick={() => void restore(pending)}>
                {t('notes.versions.confirm')}
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </section>
  )
}
