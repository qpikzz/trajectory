import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Button, Input, Modal } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { ApiError } from '../../lib/api'
import { useRouter } from '../../router/useRouter'
import { notePath } from '../app/note-path'
import { getDocumentStatus, getStorage, getStorageNodes, getStorageQuota, type Quota, type StorageNode } from './api'
import { DocumentUpload, DocumentStatus } from './DocumentUpload'
import {
  createFolder, createNote, getNote, getNotes, removeFolder, removeNote,
  renameFolder, storageErrorKey, updateNote,
  type NoteSummary,
} from '../app/storage-api'

type Entry = { kind: 'note'; note: NoteSummary } | { kind: 'node'; node: StorageNode }
type PendingDocument = StorageNode & { document_id: string }
type Action = { kind: 'new-folder' | 'new-note' } | { kind: 'rename' | 'remove'; entry: Entry }

const pendingDocument = new Set(['uploaded', 'scanning', 'parsing'])
const entryId = (entry: Entry) => entry.kind === 'note' ? entry.note.id : entry.node.id

export function StoragePage({ notesOnly = false, openTab, onChange }: {
  notesOnly?: boolean
  openTab: (path: string) => boolean
  onChange: () => void
}) {
  const { t } = useI18n()
  const { location, navigate } = useRouter()
  const [folders, setFolders] = useState<StorageNode[]>([])
  const parentId = folders.at(-1)?.id ?? null
  const [entries, setEntries] = useState<Entry[]>([])
  const [uploadActive, setUploadActive] = useState(false)
  const [uploadRequest, setUploadRequest] = useState(false)
  const [quota, setQuota] = useState<Quota | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [selectedId, setSelectedId] = useState('')
  const [action, setAction] = useState<Action | null>(null)
  const [name, setName] = useState('')
  const [actionError, setActionError] = useState('')
  const [busy, setBusy] = useState(false)
  const treeRef = useRef<HTMLUListElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const requestFocus = useRef(false)

  useEffect(() => {
    if (notesOnly) return
    const params = new URLSearchParams(location.search)
    const next = params.get('new')
    if (next === 'note' || next === 'folder') {
      setName('')
      setActionError('')
      setAction({ kind: next === 'note' ? 'new-note' : 'new-folder' })
      navigate('/storage', { replace: true })
      return
    }
    if (params.get('upload') === '1') {
      setUploadRequest(true)
      navigate('/storage', { replace: true })
      window.setTimeout(() => setUploadRequest(false), 1000)
    }
  }, [location.search, navigate, notesOnly])

  useEffect(() => {
    const request = new AbortController()
    let poll: ReturnType<typeof setTimeout> | undefined
    const loadNodes = () => notesOnly
      ? getStorageNodes(parentId ?? undefined, request.signal).then(({ nodes }) => ({ nodes, quota: null }))
      : getStorage(parentId ?? undefined, request.signal)

    function applyNodes(nodes: StorageNode[], notes: NoteSummary[]) {
      const items: Entry[] = [
        ...nodes.filter((node) => node.kind !== 'note' && (!notesOnly || node.kind === 'folder'))
          .map((node): Entry => ({ kind: 'node', node })),
        ...notes.map((note): Entry => ({ kind: 'note', note })),
      ]
      setEntries(items)
      setSelectedId((id) => items.some((item) => entryId(item) === id) ? id : items[0] ? entryId(items[0]) : '')
    }

    function schedulePoll(nodes: StorageNode[], notes: NoteSummary[]) {
      const pending = nodes.filter((node): node is PendingDocument =>
        Boolean(node.document_id && node.status && pendingDocument.has(node.status)))
      if (notesOnly || !pending.length) return

      poll = setTimeout(async () => {
        if (document.hidden) {
          schedulePoll(nodes, notes)
          return
        }
        try {
          // For a large queue a single tree request is cheaper than many status requests.
          const next = pending.length > 2
            ? (await getStorageNodes(parentId ?? undefined, request.signal)).nodes
            : await refreshDocumentStatuses(nodes, pending)
          if (request.signal.aborted) return
          applyNodes(next, notes)
          if (pending.some((previous) => !next.some((node) => node.id === previous.id && node.status && pendingDocument.has(node.status)))) {
            const refreshedQuota = await getStorageQuota(request.signal)
            if (!request.signal.aborted) setQuota(refreshedQuota)
          }
          if (!request.signal.aborted) schedulePoll(next, notes)
        } catch (failure) {
          if (request.signal.aborted) return
          if (failure instanceof ApiError && failure.status === 404) {
            await load()
          } else {
            setError(storageErrorKey(failure))
          }
        }
      }, document.hidden ? 5000 : 1500)
    }

    async function refreshDocumentStatuses(nodes: StorageNode[], pending: PendingDocument[]) {
      const updates = await Promise.all(pending.map(async (node) => {
        const document = await getDocumentStatus(node.document_id, request.signal)
        return [node.id, { ...node, status: document.status }] as const
      }))
      const byId = new Map(updates)
      return nodes.map((node) => byId.get(node.id) ?? node)
    }

    async function load() {
      try {
        const [view, notes] = await Promise.all([
          loadNodes(),
          getNotes(parentId, request.signal),
        ])
        const { nodes, quota: nextQuota } = view
        if (request.signal.aborted) return
        applyNodes(nodes, notes)
        setQuota(nextQuota)
        setError('')
        schedulePoll(nodes, notes)
      } catch (failure) {
        if (!request.signal.aborted) setError(storageErrorKey(failure))
      } finally {
        if (!request.signal.aborted) setLoading(false)
      }
    }

    void load()
    return () => {
      request.abort()
      clearTimeout(poll)
    }
  }, [parentId, notesOnly, revision])

  useEffect(() => {
    if (loading || !requestFocus.current) return
    requestFocus.current = false
    const item = treeRef.current?.querySelector<HTMLElement>('[tabindex="0"]')
    if (item) item.focus()
    else headingRef.current?.focus()
  }, [loading])

  const label = (entry: Entry) => entry.kind === 'note'
    ? entry.note.title
    : entry.node.name ?? t(entry.node.name_key ?? 'storage.system.my_data')

  function reload() {
    setLoading(true)
    setError('')
    setRevision((value) => value + 1)
  }

  function goToFolder(next: StorageNode[]) {
    if (uploadActive || (next.at(-1)?.id ?? null) === parentId) return
    setLoading(true)
    setError('')
    setFolders(next)
  }

  const close = useCallback(() => {
    if (!busy) setAction(null)
  }, [busy])

  const activate = (entry: Entry) => {
    if (entry.kind === 'note') {
      openTab(notePath(entry.note.id))
    } else if (entry.node.kind === 'folder' && !entry.node.is_system) {
      requestFocus.current = true
      goToFolder([...folders, entry.node])
    }
  }

  function navigateTree(event: KeyboardEvent, entry: Entry, index: number) {
    const step = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: entries.length - 1 }[event.key]
    if (step !== undefined) {
      event.preventDefault()
      treeRef.current?.querySelectorAll<HTMLButtonElement>('[role="treeitem"]')[step]?.focus()
    } else if (event.key === 'Enter' || (event.key === 'ArrowRight' && entry.kind === 'node')) {
      event.preventDefault()
      activate(entry)
    } else if (event.key === 'ArrowLeft' && parentId) {
      event.preventDefault()
      requestFocus.current = true
      setSelectedId(parentId)
      goToFolder(folders.slice(0, -1))
    }
  }

  function start(next: Action) {
    setName(next.kind === 'rename' ? label(next.entry) : '')
    setActionError('')
    setAction(next)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!action || busy) return
    const value = name.trim()
    if (!value && action.kind !== 'remove') {
      setActionError('storage.errors.name')
      return
    }
    setBusy(true)
    setActionError('')
    try {
      switch (action.kind) {
        case 'new-folder': {
          const folder = await createFolder(value, parentId)
          setSelectedId(folder.id)
          break
        }
        case 'new-note': {
          const note = await createNote(value, parentId)
          setSelectedId(note.id)
          openTab(notePath(note.id))
          break
        }
        case 'rename': {
          const { entry } = action
          if (entry.kind === 'note') {
            const note = await getNote(entry.note.id)
            await updateNote(note.id, note.etag, { title: value })
          } else {
            await renameFolder(entry.node, value)
          }
          break
        }
        case 'remove': {
          const { entry } = action
          if (entry.kind === 'note') await removeNote(entry.note.id)
          else await removeFolder(entry.node.id)
          break
        }
      }
      setAction(null)
      requestFocus.current = true
      reload()
      onChange()
    } catch (failure) {
      setActionError(storageErrorKey(failure))
    } finally {
      setBusy(false)
    }
  }

  const selected = entries.find((entry) => entryId(entry) === selectedId)
  const editable = selected && (selected.kind === 'note' ||
    (selected.node.kind === 'folder' && !selected.node.is_system))
  const titleKey = notesOnly ? 'app.sections.notes' : 'app.sections.storage'

  return (
    <section className="space-y-4">
      <h1 ref={headingRef} tabIndex={-1} className="type-title">{t(titleKey)}</h1>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => start({ kind: 'new-folder' })}>{t('storage.newFolder')}</Button>
        <Button onClick={() => start({ kind: 'new-note' })}>{t('storage.newNote')}</Button>
        <Button variant="ghost" disabled={!editable || loading || !!error}
          onClick={() => selected && activate(selected)}>{t('storage.open')}</Button>
        <Button variant="ghost" disabled={!editable || loading || !!error}
          onClick={() => selected && start({ kind: 'rename', entry: selected })}>{t('storage.rename')}</Button>
        <Button variant="ghost" disabled={!editable || loading || !!error}
          onClick={() => selected && start({ kind: 'remove', entry: selected })}>{t('storage.remove')}</Button>
      </div>
      {!notesOnly && (
        <DocumentUpload key={parentId ?? 'root'} parentId={parentId ?? undefined}
          quota={loading || error ? null : quota} onUploaded={() => { reload(); onChange() }} onUploadingChange={setUploadActive}
          autoOpen={uploadRequest} />
      )}
      <nav aria-label={t('storage.folderPath')} className="flex flex-wrap gap-2">
        <Button size="sm" variant="ghost" disabled={uploadActive || !parentId} onClick={() => goToFolder([])}>
          {t('storage.root')}
        </Button>
        {folders.map((folder, index) => (
          <Button key={folder.id} size="sm" variant="ghost" disabled={uploadActive} aria-current={folder.id === parentId ? 'location' : undefined}
            onClick={() => goToFolder(folders.slice(0, index + 1))}>
            {folder.name}
          </Button>
        ))}
      </nav>
      {loading ? <p role="status">{t('common.states.loading')}</p> : error ? (
        <div role="alert">
          <p>{t(error)}</p>
          <Button variant="ghost" onClick={reload}>{t('storage.retry')}</Button>
        </div>
      ) : entries.length ? (
        <ul ref={treeRef} role="tree" aria-label={t(titleKey)} className="space-y-1">
          {entries.map((entry, index) => {
            const id = entryId(entry)
            const isSelected = selectedId === id
            const kind = entry.kind === 'note' ? 'note' : entry.node.kind
            const readOnly = entry.kind === 'node' && (entry.node.is_system || entry.node.kind === 'document')
            return (
              <li key={id} role="none">
                <button type="button" role="treeitem" aria-selected={isSelected}
                  aria-disabled={readOnly || undefined} tabIndex={isSelected ? 0 : -1}
                  aria-expanded={entry.kind === 'node' && entry.node.kind === 'folder' && !readOnly ? false : undefined}
                  onFocus={() => setSelectedId(id)} onClick={() => setSelectedId(id)}
                  onDoubleClick={() => activate(entry)}
                  onKeyDown={(event) => navigateTree(event, entry, index)}
                  className={`focus-ring flex min-h-11 w-full flex-wrap items-center gap-2 rounded-sm border border-border-subtle px-3 text-left ${isSelected ? 'bg-bg-raised' : 'bg-surface'}`}>
                  <span className="type-caption text-ink-muted">{t(`storage.kind.${kind}`)}</span>
                  <span className="break-all type-body">{label(entry)}</span>
                </button>
                {entry.kind === 'node' && <DocumentStatus node={entry.node} name={label(entry)} />}
              </li>
            )
          })}
        </ul>
      ) : <p>{t('storage.empty')}</p>}
      {action ? (
        <Modal open onClose={close} title={t(`storage.dialog.${action.kind}`)}>
          <form onSubmit={(event) => void submit(event)} className="space-y-4">
            {action.kind === 'remove' ? (
              <p>{t('storage.confirmRemove', { name: label(action.entry) })}</p>
            ) : (
              <Input label={t('storage.name')} value={name} onChange={(event) => setName(event.target.value)} required />
            )}
            {actionError ? <p role="alert" className="text-error">{t(actionError)}</p> : null}
            <Button type="submit" loading={busy} variant={action.kind === 'remove' ? 'destructive' : 'primary'}>
              {t(action.kind === 'remove' ? 'storage.remove' : 'storage.confirm')}
            </Button>
          </form>
        </Modal>
      ) : null}
    </section>
  )
}
