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

  return <NoteDocument key={generation} initialNote={note} reload={reload}
    onDirty={onDirty} onTitle={onTitle} openTab={openTab} revision={revision} active={active}
    onTreeChanged={onTreeChanged} />
}

function NoteDocument({ initialNote, reload, onDirty, onTitle, openTab, revision, active, onTreeChanged }: {
  initialNote: Note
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
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<{ key: string; conflict: boolean } | null>(null)
  const [titleError, setTitleError] = useState('')
  const [retryToken, setRetryToken] = useState(0)
  const [copyError, setCopyError] = useState(false)
  const [resolved, setResolved] = useState<Record<string, WikiResolved>>({})
  const [resolveToken, setResolveToken] = useState(0)
  const [notesOpen, setNotesOpen] = useState(false)
  const closeDrawer = useCallback(() => setNotesOpen(false), [])
  const currentDraft = useRef(draft)
  const currentTitle = useRef(title)
  const updateDirty = useRef(onDirty)
  const alive = useRef(false)

  useEffect(() => { updateDirty.current = onDirty }, [onDirty])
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

  function resetTitle() {
    currentTitle.current = saved.title
    setTitle(saved.title)
    setTitleError('')
    markDirty(currentDraft.current !== saved.markdown)
  }

  function handleTitleBlur() {
    const trimmed = title.trim()
    if (!trimmed) {
      resetTitle()
      setTitleError('notes.errors.title')
      return
    }
    if (trimmed !== title) {
      currentTitle.current = trimmed
      setTitle(trimmed)
    }
    void saveTitleNow()
  }

  async function saveTitleNow() {
    const next = title.trim()
    if (!next || next === saved.title || saving || failure) return
    setSaving(true)
    try {
      const result = await updateNote(saved.id, saved.etag, { title: next })
      if (!alive.current) return
      setSaved({ ...result })
      setTitle(result.title)
      updateDirty.current(
        initialNote.id,
        currentDraft.current !== result.markdown || currentTitle.current.trim() !== result.title,
      )
      onTreeChanged()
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

  function copyDraft() {
    if (!navigator.clipboard) {
      setCopyError(true)
      return
    }
    const text = `${currentTitle.current.trim() || saved.title}\n\n${currentDraft.current}`
    void navigator.clipboard.writeText(text).then(() => setCopyError(false), () => setCopyError(true))
  }

  function openLink(link: ResolvedNoteLink) {
    if (!link.target_id) return
    openTab(link.target_type === 'note' ? notePath(link.target_id) : '/storage')
  }

  const titleLabel = t('storage.name')

  return (
    <section className="mx-auto max-w-reading space-y-4">
      <Button variant="ghost" size="sm" onClick={() => openTab('/notes')}>
        <Icon name="graph" size={16} />{t('notes.graph.title')}
      </Button>
      <h1 className="type-h1">
        <input
          value={title}
          maxLength={NOTE_TITLE_MAX_CHARS}
          aria-label={titleLabel}
          onFocus={(event) => {
            if (event.currentTarget.value === t('storage.untitled')) event.currentTarget.select()
          }}
          onChange={(event) => handleTitle(event.target.value)}
          onBlur={handleTitleBlur}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              event.currentTarget.blur()
            } else if (event.key === 'Escape') {
              event.preventDefault()
              resetTitle()
            }
          }}
          className="focus-ring w-full rounded-xs border-0 bg-transparent px-0 py-1 type-h1 text-ink"
        />
      </h1>
      {titleError ? <p role="alert" className="type-caption text-error">{t(titleError)}</p> : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        {failure ? (
          <div className="space-y-2" role="alert">
            <p>{t(failure.key)}</p>
            {failure.conflict ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" onClick={copyDraft}>{t('notes.copy')}</Button>
                <Button variant="ghost" onClick={reload}>{t('notes.reload')}</Button>
                {copyError ? <p className="type-caption text-error">{t('notes.errors.copy')}</p> : null}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" onClick={() => {
                  setFailure(null)
                  setRetryToken((value) => value + 1)
                }}>{t('storage.retry')}</Button>
                <Button variant="ghost" onClick={reload}>{t('notes.reload')}</Button>
              </div>
            )}
          </div>
        ) : (
          <p role="status" aria-live="polite" className="type-caption text-ink-muted">{t(statusKey)}</p>
        )}
        <Button size="sm" variant="ghost" className="md:hidden"
          aria-label={t('notes.drawer.open')} title={t('notes.drawer.open')}
          onClick={() => setNotesOpen(true)}>
          <Icon name="notes" size={20} />
        </Button>
      </div>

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
