import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Icon } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { ApiError } from '../../lib/api'
import { useRouter } from '../../router/useRouter'
import { extractWikiReferences, type WikiResolved } from './note-wiki'
import { NOTE_LINKS_PER_NOTE, NOTE_TITLE_MAX_CHARS } from './note-limits'
import { notePath } from './note-path'
import { NotesDrawer } from './NotesDrawer'
import { BacklinksPanel } from './BacklinksPanel'
import { VersionHistory } from './VersionHistory'
import { getNote, resolveNoteLinks, storageErrorKey, updateNote, type Note, type ResolvedNoteLink } from './storage-api'

const MilkdownEditor = lazy(() => import('./MilkdownEditor').then((module) => ({ default: module.MilkdownEditor })))
const SAVE_DELAY_MS = 1500
const RESOLVE_DELAY_MS = 400
const NO_LINKS: Record<string, WikiResolved> = {}

interface NotePageProps {
  noteId: string
  revision: number
  active: boolean
  onDirty: (id: string, dirty: boolean) => void
  onTitle: (id: string, title: string) => void
  openTab: (path: string) => boolean
  onNotesChanged: () => void
  onTreeChanged: () => void
}

export function NotePage({ noteId, revision, active, onDirty, onTitle, openTab, onNotesChanged, onTreeChanged }: NotePageProps) {
  const { t } = useI18n()
  const [note, setNote] = useState<Note | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [generation, setGeneration] = useState(0)
  const dirty = useRef(false)

  function reload() {
    dirty.current = false
    onDirty(noteId, false)
    setNote(null)
    setAttempt((value) => value + 1)
    onNotesChanged()
  }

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
  onDirty: (id: string, dirty: boolean) => void
  onTitle: (id: string, title: string) => void
  openTab: (path: string) => boolean
  revision: number
  active: boolean
  onTreeChanged: () => void
}) {
  const { t } = useI18n()
  const { location } = useRouter()
  const [draft, setDraft] = useState(initialNote.markdown)
  const [title, setTitle] = useState(initialNote.title)
  const [saved, setSaved] = useState(initialNote)
  const [title, setTitle] = useState(initialNote.title)
  const [saving, setSaving] = useState(false)
  const [titleSaving, setTitleSaving] = useState(false)
  const [failure, setFailure] = useState<{ key: string; conflict: boolean } | null>(null)
  const [titleError, setTitleError] = useState('')
  const [retryToken, setRetryToken] = useState(0)
  const [copyError, setCopyError] = useState(false)
  const [resolved, setResolved] = useState<Record<string, WikiResolved>>({})
  const [resolveToken, setResolveToken] = useState(0)
  const [notesOpen, setNotesOpen] = useState(false)
  const closeDrawer = useCallback(() => setNotesOpen(false), [])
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
  useEffect(() => { onTitle(initialNote.id, saved.title) }, [initialNote.id, saved.title, onTitle])

  useEffect(() => {
    if (failure || saving) return
    const nextTitle = title.trim()
    const titleChanged = nextTitle.length > 0 && nextTitle !== saved.title
    const markdownChanged = draft !== saved.markdown
    if (!titleChanged && !markdownChanged) return

    const timer = window.setTimeout(() => {
      const fields: { title?: string; markdown?: string } = {}
      if (titleChanged) fields.title = nextTitle
      if (markdownChanged) fields.markdown = draft
      setSaving(true)
      void updateNote(saved.id, saved.etag, fields).then((result) => {
        if (!alive.current) return
        // Keep the submitted text so server-normalized Markdown is not resaved in a loop.
        const storedTitle = titleChanged ? nextTitle : saved.title
        const storedMarkdown = markdownChanged ? draft : saved.markdown
        setSaved({ ...result, title: storedTitle, markdown: storedMarkdown })
        if (titleChanged) onTreeChanged()
        updateDirty.current(
          initialNote.id,
          currentDraft.current !== storedMarkdown || currentTitle.current.trim() !== storedTitle,
        )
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
  }, [draft, title, saved, saving, failure, retryToken, initialNote.id])

  const references = useMemo(() => extractWikiReferences(draft), [draft])

  useEffect(() => {
    if (!references.length) {
      setResolved((previous) => Object.keys(previous).length ? NO_LINKS : previous)
      return
    }
    if (!active) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      const batch = references.slice(0, NOTE_LINKS_PER_NOTE)
      resolveNoteLinks(initialNote.id, batch.map(({ syntax, query }) => ({ syntax, query })))
        .then((result) => {
          if (controller.signal.aborted) return
          const next: Record<string, WikiResolved> = {}
          for (const entry of Array.isArray(result.entries) ? result.entries : []) next[entry.syntax] = entry
          setResolved(next)
        }, () => {
          // A failed resolve must not discolor links or interrupt editing.
        })
    }, RESOLVE_DELAY_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [references, initialNote.id, active, resolveToken])

  const titleSaved = !title.trim() || title.trim() === saved.title
  const statusKey = saving
    ? 'notes.saving'
    : draft === saved.markdown && titleSaved
      ? 'notes.saved'
      : 'notes.pending'
  const brokenLinks = Object.values(resolved).filter((link) => link.status === 'broken')
  const storedBrokenLinks = (saved.links ?? []).some((link) => link.status === 'broken')
  const showBrokenNotice = brokenLinks.length > 0 || storedBrokenLinks

  async function refreshLinks() {
    if (saving || failure) return
    setSaving(true)
    try {
      const result = await updateNote(saved.id, saved.etag, { markdown: draft })
      if (!alive.current) return
      setSaved({ ...result, title: saved.title, markdown: draft })
      updateDirty.current(
        initialNote.id,
        currentDraft.current !== draft || currentTitle.current.trim() !== saved.title,
      )
      setResolveToken((value) => value + 1)
    } catch (error) {
      if (!alive.current) return
      setFailure({
        key: storageErrorKey(error),
        conflict: error instanceof ApiError && error.code === 'NOTE_VERSION_CONFLICT',
      })
    } finally {
      if (alive.current) setSaving(false)
    }
  }

  function markDirty(value: boolean) {
    updateDirty.current(initialNote.id, value)
  }

  function handleEdit(value: string) {
    currentDraft.current = value
    setDraft(value)
    markDirty(value !== saved.markdown || currentTitle.current.trim() !== saved.title)
    if (failure && !failure.conflict) setFailure(null)
  }

  function handleTitle(value: string) {
    currentTitle.current = value
    setTitle(value)
    setTitleError('')
    const trimmed = value.trim()
    markDirty(trimmed
      ? trimmed !== saved.title || currentDraft.current !== saved.markdown
      : currentDraft.current !== saved.markdown)
    if (failure && !failure.conflict) setFailure(null)
  }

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
        <MilkdownEditor initialMarkdown={initialNote.markdown} onEdit={handleEdit}
          resolved={resolved} brokenLabel={t('notes.links.broken')} onOpenLink={openLink} />
      </Suspense>

      {showBrokenNotice ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border-subtle bg-bg-raised p-3">
          <p className="type-body-sm text-ink-2">{t('notes.links.brokenNotice')}</p>
          <Button size="sm" variant="secondary" disabled={saving || Boolean(failure)}
            onClick={() => void refreshLinks()}>
            {saving ? t('notes.links.refreshing') : t('notes.links.refresh')}
          </Button>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <BacklinksPanel noteId={initialNote.id} refreshKey={saved.version ?? 0} active={active}
          onOpen={(id) => openTab(notePath(id))} />
        <VersionHistory noteId={initialNote.id} etag={saved.etag}
          currentVersion={saved.version} refreshKey={saved.version ?? 0} active={active}
          onRestored={reload} onReload={reload} />
      </div>

      {notesOpen ? (
        <NotesDrawer open onClose={closeDrawer}
          activePath={location.pathname} refreshKey={revision} onOpenTab={openTab} />
      ) : null}
    </section>
  )
}
