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

  return <NoteDocument key={generation} initialNote={note} onTitle={onTitle} markDirty={markDirty}
    reload={() => {
      markDirty(false)
      setNote(null)
      setAttempt((value) => value + 1)
    }} />
}

function NoteDocument({ initialNote, onTitle, markDirty, reload }: {
  initialNote: Note
  onTitle: (id: string, title: string) => void
  markDirty: (value: boolean) => void
  reload: () => void
}) {
  const { t } = useI18n()
  const [draft, setDraft] = useState(initialNote.markdown)
  const [saved, setSaved] = useState(initialNote)
  const [title, setTitle] = useState(initialNote.title)
  const [saving, setSaving] = useState(false)
  const [titleSaving, setTitleSaving] = useState(false)
  const [failure, setFailure] = useState<{ key: string; conflict: boolean } | null>(null)
  const [copyError, setCopyError] = useState(false)
  const currentDraft = useRef(draft)
  const updateDirty = useRef(markDirty)
  const updateTitle = useRef(onTitle)
  const alive = useRef(false)

  useEffect(() => { updateDirty.current = markDirty }, [markDirty])
  useEffect(() => { updateTitle.current = onTitle }, [onTitle])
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

  const status = saving || titleSaving ? 'notes.saving' : draft === saved.markdown ? 'notes.saved' : 'notes.pending'

  async function saveTitle() {
    const next = title.trim()
    if (!next) {
      setTitle(saved.title)
      return
    }
    if (next === saved.title || titleSaving) return
    setTitleSaving(true)
    try {
      const result = await updateNote(saved.id, saved.etag, { title: next })
      if (!alive.current) return
      setSaved((previous) => ({ ...previous, title: result.title, etag: result.etag }))
      setTitle(result.title)
      updateTitle.current(saved.id, result.title)
      if (failure && !failure.conflict) setFailure(null)
    } catch (error) {
      if (!alive.current) return
      setTitle(saved.title)
      setFailure({
        key: storageErrorKey(error),
        conflict: error instanceof ApiError && error.code === 'NOTE_VERSION_CONFLICT',
      })
    } finally {
      if (alive.current) setTitleSaving(false)
    }
  }

  return (
    <section className="space-y-4">
      <label className="block">
        <span className="sr-only">{t('storage.name')}</span>
        <input
          type="text"
          value={title}
          aria-label={t('storage.name')}
          disabled={titleSaving}
          onChange={(event) => setTitle(event.target.value)}
          onFocus={(event) => {
            if (event.currentTarget.value === t('storage.untitled')) event.currentTarget.select()
          }}
          onBlur={() => void saveTitle()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              event.currentTarget.blur()
            } else if (event.key === 'Escape') {
              event.preventDefault()
              setTitle(saved.title)
              event.currentTarget.blur()
            }
          }}
          className="w-full break-all rounded-sm border border-transparent bg-transparent px-0 py-1 type-title text-ink focus-ring hover:border-border-subtle focus:border-teal-500"
        />
      </label>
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
