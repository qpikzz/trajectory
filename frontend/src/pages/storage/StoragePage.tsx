import { NoteGraph } from './NoteGraph'
import {
  useCallback, useEffect, useMemo, useRef, useState,
  type DragEvent, type FormEvent, type KeyboardEvent,
} from 'react'
import { Button, Card, EmptyState, Icon, Input, Modal, ProgressBar } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { ApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useRouter } from '../../router/useRouter'
import { notePath } from '../app/note-path'
import { listSubjects, type Subject } from '../schedule/api'
import {
  createFolder, createNote, getNote, getNotes, removeNote, storageErrorKey,
  updateNote, type NoteSummary,
} from '../app/storage-api'
import {
  deleteNode, documentDownloadUrl, getDocumentMetadata, getStorage, getStorageNodes,
  getStorageQuota, moveNode, renameNode, setDocumentIndexed, updateNodeMetadata,
  type DocumentMetadata, type Quota, type StorageNode,
} from './api'
import { ExportDialog } from './ExportDialog'
import { fileIconName, type FileIconId } from './file-icons'
import { formatBytes } from './format'
import { StorageDetails } from './StorageDetails'
import { entryId, entryKind, entryLabel, type Entry } from './storage-types'
import { SystemDataPanel } from './SystemDataPanel'
import { UploadQueue, useUploadQueue } from './UploadQueue'

type SortKey = 'name' | 'type' | 'status' | 'date'
type Action =
  | { kind: 'new-folder' }
  | { kind: 'rename' | 'remove'; entry: Entry }
  | { kind: 'remove-many' }
  | { kind: 'move'; entries: Entry[] }

const pendingDocument = new Set(['uploaded', 'scanning', 'parsing'])
const kindRank: Record<string, number> = { folder: 0, note: 1, document: 2 }
const statusRank: Record<string, number> = {
  uploaded: 0, scanning: 1, parsing: 2, failed: 3, quarantined: 4, ready: 5,
}

function MenuItem({ children, onClick, danger = false }: {
  children: string
  onClick: () => void
  danger?: boolean
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        'focus-ring flex min-h-9 w-full items-center rounded-sm px-2 text-left type-body-sm hover:bg-bg-raised',
        danger ? 'text-error' : 'text-ink',
      )}
    >
      {children}
    </button>
  )
}

export function StoragePage({ notesOnly = false, externalRevision = 0, openTab, onChange }: {
  notesOnly?: boolean
  externalRevision?: number
  openTab: (path: string) => boolean
  onChange: () => void
}) {
  const { t, locale } = useI18n()
  const { location, navigate } = useRouter()
  const [folders, setFolders] = useState<StorageNode[]>([])
  const parentId = folders.at(-1)?.id ?? null
  const [entries, setEntries] = useState<Entry[]>([])
  const [quota, setQuota] = useState<Quota | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [selectedId, setSelectedId] = useState('')
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<SortKey>('name')
  const [action, setAction] = useState<Action | null>(null)
  const [actionError, setActionError] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [menuId, setMenuId] = useState('')
  const [notice, setNotice] = useState('')
  const [uploadError, setUploadError] = useState('')
  const [dragActive, setDragActive] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [systemOpen, setSystemOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [moveFolders, setMoveFolders] = useState<StorageNode[] | null>(null)
  const [moveTarget, setMoveTarget] = useState('root')
  const [metadata, setMetadata] = useState<DocumentMetadata | null>(null)
  const [metadataError, setMetadataError] = useState('')
  const [metadataLoading, setMetadataLoading] = useState(false)
  const [metadataRevision, setMetadataRevision] = useState(0)
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia('(min-width: 1024px)').matches)
  const dragDepth = useRef(0)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const treeRef = useRef<HTMLUListElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const requestFocus = useRef(false)

  const reload = useCallback(() => {
    setLoading(true)
    setError('')
    setRevision((value) => value + 1)
  }, [])

  const uploads = useUploadQueue(parentId ?? undefined, () => {
    reload()
    onChange()
  })
  const uploadActive = uploads.active

  const createUntitledNote = useCallback(async () => {
    if (busy) return
    setBusy(true)
    setActionError('')
    setNotice('')
    try {
      const note = await createNote(t('storage.untitled'), parentId)
      setSelectedId(note.id)
      openTab(notePath(note.id))
      onChange()
    } catch (failure) {
      setActionError(storageErrorKey(failure))
    } finally {
      setBusy(false)
    }
  }, [busy, onChange, openTab, parentId, t])

  useEffect(() => {
    if (notesOnly) return
    const params = new URLSearchParams(location.search)
    const next = params.get('new')
    if (next === 'note') {
      navigate('/storage', { replace: true })
      void createUntitledNote()
      return
    }
    if (next === 'folder') {
      setName('')
      setActionError('')
      setAction({ kind: 'new-folder' })
      navigate('/storage', { replace: true })
      return
    }
    if (params.get('upload') === '1') {
      setUploadError('')
      fileInputRef.current?.click()
      navigate('/storage', { replace: true })
    }
  }, [createUntitledNote, location.search, navigate, notesOnly])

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
      setSelectedId((id) => items.some((item) => entryId(item) === id) ? id : '')
      setChecked((previous) => {
        const visible = new Set(items.map(entryId))
        const next = new Set([...previous].filter((id) => visible.has(id)))
        return next.size === previous.size ? previous : next
      })
    }

    function schedulePoll(nodes: StorageNode[], notes: NoteSummary[]) {
      const pending = nodes.filter((node): node is StorageNode & { document_id: string; status: string } =>
        Boolean(node.document_id && node.status && pendingDocument.has(node.status)))
      if (notesOnly || !pending.length) return

      poll = setTimeout(async () => {
        if (document.hidden) {
          schedulePoll(nodes, notes)
          return
        }
        try {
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
            reload()
          } else {
            setError(storageErrorKey(failure))
          }
        }
      }, document.hidden ? 5000 : 1500)
    }

    async function refreshDocumentStatuses(nodes: StorageNode[], pending: (StorageNode & { document_id: string })[]) {
      const updates = await Promise.all(pending.map(async (node) => {
        const document = await getDocumentMetadata(node.document_id, request.signal)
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
  }, [externalRevision, parentId, notesOnly, revision, reload])

  useEffect(() => {
    if (loading || !requestFocus.current) return
    requestFocus.current = false
    const item = treeRef.current?.querySelector<HTMLElement>('[tabindex="0"]')
    if (item) item.focus()
    else headingRef.current?.focus()
  }, [loading])

  useEffect(() => {
    if (!menuId) return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setMenuId('')
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [menuId])

  const selected = entries.find((entry) => entryId(entry) === selectedId)
  const selectedNode = selected?.kind === 'node' ? selected.node : null
  const selectedDocumentId = selectedNode?.kind === 'document' ? selectedNode.document_id : undefined
  const editable = Boolean(selected) && !selectedNode?.is_system

  useEffect(() => {
    if (!selectedDocumentId) {
      setMetadata(null)
      setMetadataLoading(false)
      setMetadataError('')
      return
    }
    const controller = new AbortController()
    setMetadataLoading(true)
    setMetadataError('')
    getDocumentMetadata(selectedDocumentId, controller.signal).then((next) => {
      if (!controller.signal.aborted) setMetadata(next)
    }).catch((failure) => {
      if (!controller.signal.aborted) setMetadataError(storageErrorKey(failure))
    }).finally(() => {
      if (!controller.signal.aborted) setMetadataLoading(false)
    })
    return () => controller.abort()
  }, [selectedDocumentId, metadataRevision])

  useEffect(() => {
    const controller = new AbortController()
    listSubjects(controller.signal).then(setSubjects).catch(() => undefined)
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)')
    const update = () => setIsDesktop(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  const visibleEntries = useMemo(() => {
    const collator = new Intl.Collator(locale)
    const query = search.trim().toLocaleLowerCase(locale)
    const list = query
      ? entries.filter((entry) => entryLabel(entry, t).toLocaleLowerCase(locale).includes(query))
      : entries
    const dateValue = (entry: Entry) =>
      entry.kind === 'note' ? '' : entry.node.updated_at ?? entry.node.created_at ?? ''
    return [...list].sort((left, right) => {
      if (sort === 'type') {
        const byKind = kindRank[entryKind(left)] - kindRank[entryKind(right)]
        if (byKind) return byKind
      }
      if (sort === 'status') {
        const leftStatus = left.kind === 'node' && left.node.status ? statusRank[left.node.status] : 99
        const rightStatus = right.kind === 'node' && right.node.status ? statusRank[right.node.status] : 99
        if (leftStatus !== rightStatus) return leftStatus - rightStatus
      }
      if (sort === 'date') {
        const byDate = dateValue(right).localeCompare(dateValue(left))
        if (byDate) return byDate
      }
      return collator.compare(entryLabel(left, t), entryLabel(right, t))
    })
  }, [entries, search, sort, locale, t])

  const allChecked = visibleEntries.length > 0 && visibleEntries.every((entry) => checked.has(entryId(entry)))

  function goToFolder(next: StorageNode[]) {
    if (uploadActive || (next.at(-1)?.id ?? null) === parentId) return
    setLoading(true)
    setError('')
    setNotice('')
    setChecked(new Set())
    setSelectedId('')
    setFolders(next)
  }

  function toggleChecked(id: string) {
    setChecked((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function activate(entry: Entry) {
    setSelectedId(entryId(entry))
    if (entry.kind === 'note') {
      openTab(notePath(entry.note.id))
    } else if (entry.node.kind === 'folder') {
      if (entry.node.is_system) setSystemOpen(true)
      else {
        requestFocus.current = true
        goToFolder([...folders, entry.node])
      }
    }
  }

  function navigateTree(event: KeyboardEvent, entry: Entry, index: number) {
    const step = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: visibleEntries.length - 1 }[event.key]
    if (step !== undefined) {
      event.preventDefault()
      treeRef.current?.querySelectorAll<HTMLButtonElement>('[role="treeitem"]')[Math.max(0, step)]?.focus()
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      activate(entry)
    } else if (event.key === 'ArrowRight' && entry.kind === 'node' && entry.node.kind === 'folder') {
      event.preventDefault()
      activate(entry)
    } else if (event.key === 'ArrowLeft' && parentId) {
      event.preventDefault()
      requestFocus.current = true
      setSelectedId(parentId)
      goToFolder(folders.slice(0, -1))
    } else if (event.key === 'F2') {
      event.preventDefault()
      const system = entry.kind === 'node' && entry.node.is_system
      if (!system) start({ kind: 'rename', entry })
    } else if (event.key === 'Delete') {
      event.preventDefault()
      const system = entry.kind === 'node' && entry.node.is_system
      if (!system) start({ kind: 'remove', entry })
    } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault()
      setMenuId(entryId(entry))
    }
  }

  function start(next: Action) {
    setActionError('')
    setNotice('')
    setName(next.kind === 'rename' ? entryLabel(next.entry, t) : '')
    setAction(next)
    if (next.kind === 'move') {
      setMoveTarget('root')
      setMoveFolders(null)
      void loadAllFolders()
    }
  }

  function metadataTarget(entry: Entry) {
    if (entry.kind === 'node') return { id: entry.node.id, version: entry.node.version }
    const { storage_node_id: id, storage_version: version } = entry.note
    return id && version ? { id, version } : null
  }

  async function saveMetadata(entry: Entry, fields: { icon?: FileIconId | null; tags?: string[]; subject_ids?: string[] }) {
    const target = metadataTarget(entry)
    if (!target) return
    setNotice('')
    setUploadError('')
    try {
      await updateNodeMetadata(target, fields)
      setNotice('storage.notice.saved')
      reload()
      onChange()
    } catch (failure) {
      setUploadError(storageErrorKey(failure))
    }
  }

  async function loadAllFolders() {
    const found: StorageNode[] = []
    async function walk(parent?: string) {
      const { nodes } = await getStorageNodes(parent)
      for (const node of nodes) {
        if (node.kind === 'folder' && !node.is_system) {
          found.push(node)
          await walk(node.id)
        }
      }
    }
    try {
      await walk()
      setMoveFolders(found)
    } catch (failure) {
      setActionError(storageErrorKey(failure))
      setMoveFolders([])
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!action || busy) return
    const value = name.trim()
    if (!value && (action.kind === 'new-folder' || action.kind === 'rename')) {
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
        case 'rename': {
          const { entry } = action
          if (entry.kind === 'note') {
            const note = await getNote(entry.note.id)
            await updateNote(note.id, note.etag, { title: value })
          } else {
            await renameNode(entry.node, value)
          }
          break
        }
        case 'remove': {
          const { entry } = action
          if (entry.kind === 'note') await removeNote(entry.note.id)
          else await deleteNode(entry.node.id)
          break
        }
        case 'remove-many': {
          const targets = entries.filter((entry) => checked.has(entryId(entry)))
          for (const entry of targets) {
            if (entry.kind === 'note') await removeNote(entry.note.id)
            else await deleteNode(entry.node.id)
          }
          setChecked(new Set())
          break
        }
        case 'move': {
          const target = moveTarget === 'root' ? null : moveTarget
          for (const entry of action.entries) {
            if (entry.kind === 'note') {
              const note = await getNote(entry.note.id)
              await updateNote(note.id, note.etag, { parent_id: target })
            } else {
              await moveNode(entry.node, target)
            }
          }
          setChecked(new Set())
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

  function enqueue(files: FileList | File[]) {
    if (notesOnly || !files.length) return
    if (quota && !quota.upload_allowed) {
      setUploadError('storage.error.quota')
      return
    }
    setUploadError('')
    uploads.addFiles(files)
  }

  function onDrop(event: DragEvent) {
    event.preventDefault()
    dragDepth.current = 0
    setDragActive(false)
    if (notesOnly) return
    enqueue(event.dataTransfer.files)
  }

  function onDragEnter(event: DragEvent) {
    if (notesOnly) return
    event.preventDefault()
    dragDepth.current += 1
    setDragActive(true)
  }

  function onDragLeave() {
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (!dragDepth.current) setDragActive(false)
  }

  async function toggleIndex(entry: Entry, indexed: boolean) {
    if (entry.kind !== 'node' || entry.node.kind !== 'document' || !entry.node.document_id) return
    setNotice('')
    try {
      await setDocumentIndexed(entry.node.document_id, indexed)
      setMetadataRevision((value) => value + 1)
      setNotice(indexed ? 'storage.notice.indexed' : 'storage.notice.excluded')
    } catch (failure) {
      setNotice(storageErrorKey(failure))
    }
  }

  const used = quota ? quota.used_bytes + quota.reserved_bytes : 0
  const titleKey = notesOnly ? 'app.sections.notes' : 'app.sections.storage'
  const details = selected ? (
    <StorageDetails
      entry={selected}
      metadata={metadata}
      metadataLoading={metadataLoading}
      metadataError={metadataError}
      subjects={subjects}
      onOpen={() => activate(selected)}
      onRename={() => { setDetailsOpen(false); start({ kind: 'rename', entry: selected }) }}
      onMove={() => { setDetailsOpen(false); start({ kind: 'move', entries: [selected] }) }}
      onDelete={() => { setDetailsOpen(false); start({ kind: 'remove', entry: selected }) }}
      onIndex={(indexed) => void toggleIndex(selected, indexed)}
      onSaveMetadata={(fields) => void saveMetadata(selected, fields)}
    />
  ) : null

  return (
    <section
      className="relative space-y-4"
      onDragOver={(event) => { if (!notesOnly) event.preventDefault() }}
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <h1 ref={headingRef} tabIndex={-1} className="type-title">{t(titleKey)}</h1>
      <div className="grid auto-rows-fr grid-cols-2 gap-2 *:min-h-11 *:min-w-0 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        <Button size="sm" onClick={() => start({ kind: 'new-folder' })}>{t('storage.newFolder')}</Button>
        <Button size="sm" disabled={busy} onClick={() => void createUntitledNote()}>{t('storage.newNote')}</Button>
        {!notesOnly ? <>
          <Button size="sm" variant="secondary" leadingIcon={<Icon name="graph" size={16} className="shrink-0" />} onClick={() => openTab('/notes')}>{t('notes.graph.title')}</Button>
          <Button size="sm" variant="secondary" onClick={() => fileInputRef.current?.click()}>{t('storage.upload')}</Button>
          <Button size="sm" variant="ghost" onClick={() => setExportOpen(true)}>{t('storage.export.open')}</Button>
        </> : null}
        <Button size="sm" variant="ghost" disabled={!selected} onClick={() => selected && activate(selected)}>{t('storage.open')}</Button>
        <Button size="sm" variant="ghost" disabled={!editable || loading || !!error}
          onClick={() => selected && start({ kind: 'rename', entry: selected })}>{t('storage.rename')}</Button>
        <Button size="sm" variant="ghost" disabled={!editable || loading || !!error}
          onClick={() => selected && start({ kind: 'move', entries: [selected] })}>{t('storage.move.title')}</Button>
        <Button size="sm" variant="ghost" disabled={!editable || loading || !!error}
          onClick={() => selected && start({ kind: 'remove', entry: selected })}>{t('storage.remove')}</Button>
        <Button size="sm" variant="ghost" disabled={!selected} onClick={() => setDetailsOpen(true)}>{t('storage.details.title')}</Button>
      </div>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,.docx,.md"
        className="hidden"
        aria-label={t('storage.upload')}
        onChange={(event) => {
          if (event.target.files) enqueue(event.target.files)
          event.target.value = ''
        }}
      />
      {notice ? <p role="status" className="type-body-sm text-ink-2">{t(notice)}</p> : null}
      {uploadError ? <p role="alert" className="type-body-sm text-error">{t(uploadError)}</p> : null}
      {notesOnly && <NoteGraph key={externalRevision + ':' + revision} open={openTab} />}
      {!notesOnly && quota ? (
        <Card className="space-y-2 border border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="type-body font-medium text-ink">{t('storage.quota.title')}</h2>
            <p className="type-body-sm text-ink-2">
              {t('storage.used', { used: formatBytes(used, locale), total: formatBytes(quota.limit_bytes, locale) })}
            </p>
          </div>
          <ProgressBar value={used} max={quota.limit_bytes} label={t('storage.quota.title')} />
          {!quota.upload_allowed ? <p className="type-caption text-error">{t('storage.quota.downgrade')}</p> : null}
        </Card>
      ) : null}
      {!notesOnly ? <UploadQueue items={uploads.items} onCancel={uploads.cancel} onRetry={uploads.retry} onDismiss={uploads.dismiss} /> : null}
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
      <div className="flex flex-col gap-4 lg:flex-row">
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <Input
              containerClassName="flex-1"
              label={t('storage.search')}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <label className="flex flex-col gap-2 type-body-sm font-medium text-ink">
              {t('storage.sort.label')}
              <select
                value={sort}
                onChange={(event) => setSort(event.target.value as SortKey)}
                className="min-h-12 rounded-sm border border-border bg-surface px-3 type-body text-ink focus-ring"
              >
                <option value="name">{t('storage.sort.name')}</option>
                <option value="type">{t('storage.sort.type')}</option>
                <option value="status">{t('storage.sort.status')}</option>
                <option value="date">{t('storage.sort.date')}</option>
              </select>
            </label>
          </div>
          {entries.length ? (
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex min-h-11 items-center gap-2 type-body-sm text-ink">
                <input type="checkbox" checked={allChecked} onChange={() => {
                  setChecked(allChecked ? new Set() : new Set(visibleEntries.map(entryId)))
                }} className="size-6 accent-teal-500 focus-ring" />
                {t('storage.selection.all')}
              </label>
              {checked.size ? <>
                <span className="type-caption text-ink-2">{t('storage.selection.count', { count: checked.size })}</span>
                <Button size="sm" variant="ghost" onClick={() => start({ kind: 'move', entries: entries.filter((entry) => checked.has(entryId(entry))) })}>
                  {t('storage.selection.move')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => start({ kind: 'remove-many' })}>{t('storage.selection.delete')}</Button>
              </> : null}
            </div>
          ) : null}
          {loading ? <p role="status">{t('common.states.loading')}</p> : error ? (
            <div role="alert" className="space-y-2">
              <p>{t(error)}</p>
              <Button size="sm" variant="ghost" onClick={reload}>{t('storage.retry')}</Button>
            </div>
          ) : visibleEntries.length ? (
            <ul ref={treeRef} role="tree" aria-label={t(titleKey)} className="space-y-1">
              {visibleEntries.map((entry, index) => {
                const id = entryId(entry)
                const isSelected = selectedId === id
                const kind = entryKind(entry)
                const system = entry.kind === 'node' && entry.node.is_system
                const node = entry.kind === 'node' ? entry.node : null
                const icon = entry.kind === 'note' ? entry.note.icon : node?.icon
                const isDocument = kind === 'document'
                return (
                  <li key={id} role="none" className="relative">
                    <div className={cn(
                      'flex min-h-11 items-center gap-2 rounded-sm border px-2',
                      isSelected ? 'border-teal-500 bg-bg-raised' : 'border-border-subtle bg-surface',
                    )}>
                      <input
                        type="checkbox"
                        checked={checked.has(id)}
                        aria-label={t('storage.selection.item', { name: entryLabel(entry, t) })}
                        onChange={() => toggleChecked(id)}
                        className="size-6 shrink-0 accent-teal-500 focus-ring"
                      />
                      <button
                        type="button"
                        role="treeitem"
                        aria-selected={isSelected}
                        tabIndex={isSelected || (!selectedId && index === 0) ? 0 : -1}
                        aria-expanded={kind === 'folder' && !system ? false : undefined}
                        onFocus={() => setSelectedId(id)}
                        onClick={() => setSelectedId(id)}
                        onDoubleClick={() => activate(entry)}
                        onKeyDown={(event) => navigateTree(event, entry, index)}
                        className="focus-ring flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-sm px-1 text-left"
                      >
                        <Icon name={fileIconName(icon, kind)} size={16} className="shrink-0 text-ink-2" />
                        <span className="flex min-w-0 flex-1 flex-col justify-center sm:flex-row sm:items-center sm:gap-2">
                          <span className="shrink-0 type-caption text-ink-muted">{t(`storage.kind.${kind}`)}</span>
                          <span className="min-w-0 flex-1 truncate type-body" title={entryLabel(entry, t)}>{entryLabel(entry, t)}</span>
                          {node?.status ? <span className="truncate type-caption text-ink-muted">{t(`storage.status.${node.status}`)}</span> : null}
                          {node?.size_bytes ? <span className="shrink-0 type-caption text-ink-muted">{formatBytes(node.size_bytes, locale)}</span> : null}
                        </span>
                      </button>
                      {isDocument && node?.document_id && node.status === 'ready' ? (
                        <a
                          className="focus-ring shrink-0 rounded-sm px-2 py-1 type-caption text-teal-500"
                          href={documentDownloadUrl(node.document_id)}
                          download
                          aria-label={t('storage.downloadFile', { name: entryLabel(entry, t) })}
                        >
                          {t('storage.download')}
                        </a>
                      ) : null}
                      <button
                        type="button"
                        aria-label={t('storage.actionsFor', { name: entryLabel(entry, t) })}
                        aria-haspopup="menu"
                        aria-expanded={menuId === id}
                        onClick={() => setMenuId(menuId === id ? '' : id)}
                        className="focus-ring flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-sm text-ink-2"
                      >
                        <Icon name="menu" size={16} />
                      </button>
                    </div>
                    {menuId === id ? <>
                      <button type="button" aria-hidden="true" tabIndex={-1}
                        className="fixed inset-0 z-10 cursor-default" onClick={() => setMenuId('')} />
                      <div role="menu" aria-label={t('storage.actions')}
                        className="absolute right-2 top-full z-20 mt-1 w-52 rounded-sm border border-border bg-surface p-1 shadow-2">
                        <MenuItem onClick={() => { setMenuId(''); activate(entry) }}>{t('storage.open')}</MenuItem>
                        {!system ? <>
                          <MenuItem onClick={() => { setMenuId(''); start({ kind: 'rename', entry }) }}>{t('storage.rename')}</MenuItem>
                          <MenuItem onClick={() => { setMenuId(''); start({ kind: 'move', entries: [entry] }) }}>{t('storage.move.title')}</MenuItem>
                        </> : null}
                        {isDocument && node?.document_id && node.status === 'ready' ? (
                          <MenuItem onClick={() => { setMenuId(''); window.open(documentDownloadUrl(node.document_id!), '_blank', 'noopener') }}>
                            {t('storage.download')}
                          </MenuItem>
                        ) : null}
                        {isDocument && !system ? (
                          <MenuItem onClick={() => { setMenuId(''); void toggleIndex(entry, false) }}>
                            {t('storage.details.excludeIndex')}
                          </MenuItem>
                        ) : null}
                        {!system ? (
                          <MenuItem danger onClick={() => { setMenuId(''); start({ kind: 'remove', entry }) }}>{t('storage.remove')}</MenuItem>
                        ) : null}
                      </div>
                    </> : null}
                  </li>
                )
              })}
            </ul>
          ) : search.trim() ? (
            <EmptyState
              title={t('storage.searchEmpty')}
              description={t('storage.searchEmptyHint')}
              action={<Button size="sm" variant="secondary" onClick={() => setSearch('')}>{t('storage.clearSearch')}</Button>}
            />
          ) : (
            <EmptyState title={t('storage.empty')} description={t('storage.emptyHint')} />
          )}
        </div>
        {details && isDesktop && detailsOpen ? (
          <aside className="hidden lg:block lg:w-80">
            <Card className="border border-border">{details}</Card>
          </aside>
        ) : null}
      </div>
      {action ? (
        <Modal open onClose={() => { if (!busy) setAction(null) }} title={actionTitle(action, t)}>
          <form onSubmit={(event) => void submit(event)} className="space-y-4">
            {action.kind === 'remove' ? (
              <p>{t('storage.confirmRemove', { name: entryLabel(action.entry, t) })}</p>
            ) : action.kind === 'remove-many' ? (
              <p>{t('storage.selection.confirmRemove', { count: checked.size })}</p>
            ) : action.kind === 'move' ? (
              <label className="flex flex-col gap-2 type-body-sm font-medium text-ink">
                {t('storage.move.target')}
                {moveFolders === null ? <p role="status" className="type-body-sm text-ink-2">{t('common.states.loading')}</p> : (
                  <select value={moveTarget} onChange={(event) => setMoveTarget(event.target.value)}
                    className="min-h-12 rounded-sm border border-border bg-surface px-3 type-body text-ink focus-ring">
                    <option value="root">{t('storage.move.root')}</option>
                    {moveFolders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
                  </select>
                )}
              </label>
            ) : (
              <Input label={t('storage.name')} value={name} onChange={(event) => setName(event.target.value)} required />
            )}
            {actionError ? <p role="alert" className="text-error">{t(actionError)}</p> : null}
            <Button type="submit" loading={busy} variant={action.kind === 'remove' || action.kind === 'remove-many' ? 'destructive' : 'primary'}>
              {t(action.kind === 'remove' || action.kind === 'remove-many' ? 'storage.remove' : 'storage.confirm')}
            </Button>
          </form>
        </Modal>
      ) : null}
      {selected && !isDesktop ? (
        <Modal open={detailsOpen} onClose={() => setDetailsOpen(false)} title={t('storage.details.title')}>
          {details}
        </Modal>
      ) : null}
      <SystemDataPanel open={systemOpen} onClose={() => setSystemOpen(false)} />
      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} />
      {dragActive ? (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-bg-base/70 p-6">
          <p className="rounded-md border border-teal-500 bg-surface px-6 py-4 type-title text-teal-500">{t('storage.dropHint')}</p>
        </div>
      ) : null}
    </section>
  )
}

function actionTitle(action: Action, t: (key: string) => string) {
  switch (action.kind) {
    case 'new-folder': return t('storage.dialog.new-folder')
    case 'rename': return t('storage.dialog.rename')
    case 'remove':
    case 'remove-many': return t('storage.dialog.remove')
    case 'move': return t('storage.move.title')
  }
}
