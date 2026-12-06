import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { getNote, storageErrorKey, updateNote, type Note } from './storage-api'

import { ApiError } from '../../lib/api'

const MilkdownEditor = lazy(() => import('./MilkdownEditor').then((module) => ({ default: module.MilkdownEditor })))
const SAVE_DELAY_MS = 650

interface NotePageProps {
  noteId: string
  revision: number
  onDirty: (id: string, dirty: boolean) => void
  onTitle: (id: string, title: string) => void
}

export function NotePage({ noteId, revision, onDirty, onTitle }: NotePageProps) {
  const { t } = useI18n()
  const [note, setNote] = useState<Note | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [generation, setGeneration] = useState(0)
  const dirty = useRef(false)

  useEffect(() => {
    if (dirty.current) return
    const request = new AbortController()
    setError('')
    getNote(noteId, request.signal).then((result) => {
      if (request.signal.aborted || dirty.current) return
      setNote(result)
      onTitle(noteId, result.title)
      setGeneration((value) => value + 1)
    }, (failure: unknown) => {
      if (request.signal.aborted || dirty.current) return
      setNote(null)
      setError(storageErrorKey(failure))
    })
    return () => request.abort()
  }, [noteId, attempt, revision, onTitle])

  function markDirty(value: boolean) {
    dirty.current = value
    onDirty(noteId, value)
  }

  if (error) return (
    <div role="alert">
      <p>{t(error)}</p>
      <Button variant="ghost" onClick={() => setAttempt((value) => value + 1)}>{t('storage.retry')}</Button>
    </div>
  )
  if (!note) return <p role="status">{t('common.states.loading')}</p>

  return <NoteDocument key={generation} initialNote={note} markDirty={markDirty}
    reload={() => {
      markDirty(false)
      setNote(null)
      setAttempt((value) => value + 1)
    }} />
}

function NoteDocument({ initialNote, markDirty, reload }: {
  initialNote: Note
  markDirty: (value: boolean) => void
  reload: () => void
}) {
  const { t } = useI18n()
  const [draft, setDraft] = useState(initialNote.markdown)
  const [saved, setSaved] = useState(initialNote)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<{ key: string; conflict: boolean } | null>(null)
  const [copyError, setCopyError] = useState(false)
  const currentDraft = useRef(draft)
  const updateDirty = useRef(markDirty)
  const alive = useRef(false)

  useEffect(() => { updateDirty.current = markDirty }, [markDirty])
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  useEffect(() => {
    if (draft === saved.markdown || saving || failure) return
    const timer = window.setTimeout(() => {
      setSaving(true)
      void updateNote(saved.id, saved.etag, { markdown: draft }).then((result) => {
        if (!alive.current) return
        // Compare with the submitted text to avoid resaving server-normalized Markdown.
        setSaved({ ...result, markdown: draft })
        updateDirty.current(currentDraft.current !== draft)
      }, (error: unknown) => {
        if (!alive.current) return
        setFailure({
          key: storageErrorKey(error),
          conflict: error instanceof ApiError && error.code === 'NOTE_VERSION_CONFLICT',
        })
      }).finally(() => {
        if (alive.current) setSaving(false)
      })
    }, SAVE_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [draft, saved, saving, failure])

  const status = saving ? 'notes.saving' : draft === saved.markdown ? 'notes.saved' : 'notes.pending'

  return (
    <section className="space-y-4">
      <h1 className="break-all type-title">{saved.title}</h1>
      {failure ? (
        <div className="space-y-2" role="alert">
          <p>{t(failure.key)}</p>
          {failure.conflict ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => {
                if (!navigator.clipboard) {
                  setCopyError(true)
                  return
                }
                void navigator.clipboard.writeText(draft).then(() => setCopyError(false), () => setCopyError(true))
              }}>{t('notes.copy')}</Button>
              <Button variant="ghost" onClick={reload}>{t('notes.reload')}</Button>
              {copyError ? <p>{t('notes.errors.copy')}</p> : null}
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setFailure(null)}>{t('storage.retry')}</Button>
              <Button variant="ghost" onClick={reload}>{t('notes.reload')}</Button>
            </div>
          )}
        </div>
      ) : <p className="type-caption text-ink-muted" role="status">{t(status)}</p>}
      <Suspense fallback={<p role="status">{t('common.states.loading')}</p>}>
        <MilkdownEditor initialMarkdown={initialNote.markdown} onEdit={(value) => {
          currentDraft.current = value
          setDraft(value)
          markDirty(saving || value !== saved.markdown)
          if (failure && !failure.conflict) setFailure(null)
        }} />
      </Suspense>
    </section>
  )
}
