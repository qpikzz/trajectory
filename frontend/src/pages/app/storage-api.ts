import { clearCsrfToken, prepareAuth } from '../../auth/api'
import { ApiError, apiRequest, readJson } from '../../lib/api'
import type { FileIconId } from '../storage/file-icons'
import type { StorageNode } from '../storage/api'

export interface NoteSummary {
  id: string
  title: string
  parent_id?: string | null
  storage_node_id?: string
  storage_version?: number
  icon?: FileIconId | null
  tags?: string[]
  subject_ids?: string[]
}

export interface NoteSearchItem {
  id: string
  title: string
  snippet: string
  version: number
  updated_at: string
}

export type NoteTargetType = 'note' | 'document'
export type NoteLinkStatus = 'ok' | 'broken'

export interface NoteLink {
  target_id: string | null
  target_type: NoteTargetType
  status: NoteLinkStatus
}

export interface Note extends NoteSummary {
  markdown: string
  etag: string
  version?: number
  updated_at?: string
  links?: NoteLink[]
}

export interface WikiReferenceInput {
  syntax: string
  query: string
}

export interface ResolvedNoteLink {
  syntax: string
  target_id: string | null
  target_type: NoteTargetType
  status: NoteLinkStatus
}

export interface Backlink {
  source_note_id: string
  title: string
  target_type: NoteTargetType
}

export interface NoteVersion {
  version: number
  editor: string
  created_at: string
  etag: string
}

export function storageErrorKey(error: unknown) {
  if (!(error instanceof ApiError)) return 'storage.errors.request'
  switch (error.code) {
    case 'NOT_FOUND': return 'storage.errors.missing'
    case 'UNAUTHENTICATED': return 'storage.errors.session'
    case 'RATE_LIMITED': return 'storage.errors.rate'
    case 'VALIDATION_ERROR': return 'storage.errors.name'
    case 'NOTE_TOO_LARGE': return 'notes.errors.size'
    case 'NOTE_LINK_INVALID': return 'notes.errors.link'
    case 'NOTE_VERSION_NOT_FOUND': return 'notes.errors.version'
    case 'NOTE_VERSION_CONFLICT':
    case 'STORAGE_VERSION_CONFLICT': return 'notes.errors.conflict'
    case 'QUOTA_EXCEEDED': return 'storage.error.quota'
    case 'FILE_TOO_LARGE': return 'storage.error.size'
    case 'FILE_TYPE_FORBIDDEN': return 'storage.error.type'
    case 'SYSTEM_NODE_READONLY': return 'storage.errors.readonly'
    case 'STORAGE_CYCLE': return 'storage.errors.move'
    case 'DOCUMENT_NOT_READY': return 'storage.errors.notReady'
    case 'DOCUMENT_QUARANTINED': return 'storage.errors.quarantined'
    case 'EXPORT_TOO_LARGE': return 'storage.export.error.tooLarge'
    case 'EXPORT_NOT_READY': return 'storage.export.error.notReady'
    case 'EXPORT_EXPIRED': return 'storage.export.error.expired'
    default: return 'storage.errors.request'
  }
}

function read<T>(path: string, signal?: AbortSignal): Promise<T> {
  return apiRequest(path, { signal }).then(readJson<T>)
}

async function write<T>(path: string, method: string, body?: object, etag?: string): Promise<T> {
  const headers = new Headers()
  if (body) headers.set('Content-Type', 'application/json')
  if (etag) headers.set('If-Match', etag)
  const send = async () => {
    headers.set('X-CSRF-Token', await prepareAuth())
    return apiRequest(path, { method, headers, body: body && JSON.stringify(body) }).then(readJson<T>)
  }
  try {
    return await send()
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'CSRF_INVALID') throw error
    clearCsrfToken()
    return send()
  }
}

export async function getNotes(parentId: string | null, signal?: AbortSignal) {
  const params = new URLSearchParams()
  if (parentId) params.set('parent_id', parentId)
  const items: NoteSummary[] = []
  let cursor: string | null = null
  do {
    if (cursor) params.set('cursor', cursor)
    const page: { items: NoteSummary[]; next_cursor: string | null } =
      await read(`/notes?${params}`, signal)
    items.push(...page.items)
    cursor = page.next_cursor
  } while (cursor)
  return items
}

const noteEndpoint = (id: string) => `/notes/${encodeURIComponent(id)}`
const nodeEndpoint = (id: string) => `/storage/nodes/${encodeURIComponent(id)}`

export function searchNotes(query: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ q: query, limit: '8' })
  return read<{ items: NoteSearchItem[] }>(`/notes/search?${params}`, signal)
}

export const getNote = (id: string, signal?: AbortSignal) => read<Note>(noteEndpoint(id), signal)
export const resolveNoteLinks = (id: string, references: WikiReferenceInput[]) =>
  write<{ entries: ResolvedNoteLink[] }>(`${noteEndpoint(id)}/links/resolve`, 'POST', { references })
export const getBacklinks = (id: string, signal?: AbortSignal) =>
  read<{ links: Backlink[] }>(`${noteEndpoint(id)}/backlinks`, signal)
export const getNoteVersions = (id: string, signal?: AbortSignal) =>
  read<{ items: NoteVersion[] }>(`${noteEndpoint(id)}/versions`, signal)
export const restoreNoteVersion = (id: string, version: number, etag: string) =>
  write<Note>(`${noteEndpoint(id)}/versions/${version}/restore`, 'POST', undefined, etag)
export const createFolder = (name: string, parent_id: string | null) =>
  write<StorageNode>('/storage/nodes', 'POST', { kind: 'folder', name, parent_id })
export const createNote = (title: string, parent_id: string | null) =>
  write<NoteSummary>('/notes', 'POST', { title, parent_id, markdown: '' })
export const updateNote = (id: string, etag: string, fields: { title?: string; markdown?: string; parent_id?: string | null }) =>
  write<Note>(noteEndpoint(id), 'PUT', fields, etag)
export const renameFolder = (node: StorageNode, name: string) =>
  write<StorageNode>(nodeEndpoint(node.id), 'PATCH', { name, version: node.version })
export const removeFolder = (id: string) => write(nodeEndpoint(id), 'DELETE')
export const removeNote = (id: string) => write(noteEndpoint(id), 'DELETE')
