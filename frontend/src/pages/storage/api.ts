import { clearCsrfToken, prepareAuth } from '../../auth/api'
import { ApiError, apiRequest, readJson } from '../../lib/api'
import type { FileIconId } from './file-icons'

export type DocumentStatus = 'uploaded' | 'scanning' | 'parsing' | 'ready' | 'failed' | 'quarantined'

export interface StorageNode {
  id: string
  parent_id?: string | null
  kind: 'folder' | 'note' | 'document'
  name: string | null
  name_key: string | null
  icon?: FileIconId | null
  status: DocumentStatus | null
  size_bytes: number
  version: number
  is_system: boolean
  tags?: string[]
  subject_ids?: string[]
  document_id?: string
  note_id?: string
  created_at?: string
  updated_at?: string
}

export interface Quota {
  plan?: 'free' | 'plus' | 'pro'
  limit_bytes: number
  used_bytes: number
  reserved_bytes: number
  upload_allowed: boolean
}

export interface DocumentMetadata {
  id: string
  node_id: string
  name: string
  document_type: string
  size_bytes: number
  status: DocumentStatus
  indexed: boolean
  failure_code: string | null
  created_at: string
  updated_at: string
}

export interface SystemFile {
  id: string
  file_name: string
  kind: string
  name_key: string | null
  version: number
  locale: string
  updated_at: string
}

export interface SystemFileContent extends SystemFile {
  content: string
}

export interface ExportJob {
  export_id: string
  status: 'queued' | 'processing' | 'ready' | 'failed' | 'expired'
  size_bytes: number
  created_at: string
  expires_at: string
  failure_code: string | null
}

export interface ExportLink {
  download_url: string
  expires_at: string
}

export function getStorageNodes(parentId: string | undefined, signal?: AbortSignal) {
  const query = parentId ? '?' + new URLSearchParams({ parent_id: parentId }) : ''
  return apiRequest('/storage/tree' + query, { signal }).then(readJson<{ nodes: StorageNode[] }>)
}

export async function getStorage(parentId: string | undefined, signal?: AbortSignal) {
  const [tree, quota] = await Promise.all([
    getStorageNodes(parentId, signal),
    getStorageQuota(signal),
  ])
  return { nodes: tree.nodes, quota }
}

export function getStorageQuota(signal?: AbortSignal) {
  return apiRequest('/storage/quota', { signal }).then(readJson<Quota>)
}

export function getDocumentMetadata(id: string, signal?: AbortSignal) {
  return apiRequest(`/storage/documents/${encodeURIComponent(id)}`, { signal })
    .then(readJson<DocumentMetadata>)
}

export function getDocumentStatus(id: string, signal?: AbortSignal) {
  return getDocumentMetadata(id, signal)
}

export function documentDownloadUrl(id: string) {
  return '/api/v1/storage/documents/' + encodeURIComponent(id) + '/download'
}

function uploadBody(file: File, parentId: string | undefined, documentType: string) {
  const body = new FormData()
  body.set('file', file)
  body.set('document_type', documentType)
  if (parentId) body.set('parent_id', parentId)
  return body
}

export async function uploadDocument(
  file: File,
  parentId: string | undefined,
  signal: AbortSignal,
  documentType = 'other',
) {
  const send = async () => apiRequest('/storage/documents', {
    method: 'POST',
    signal,
    body: uploadBody(file, parentId, documentType),
    headers: {
      'X-CSRF-Token': await prepareAuth(),
      'X-Document-Size': String(file.size),
    },
  })
  try {
    return await send()
  } catch (error) {
    if (signal.aborted || !(error instanceof ApiError) || error.code !== 'CSRF_INVALID') throw error
    clearCsrfToken()
    return send()
  }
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

const nodeEndpoint = (id: string) => `/storage/nodes/${encodeURIComponent(id)}`

export function renameNode(node: StorageNode, name: string) {
  return write<StorageNode>(nodeEndpoint(node.id), 'PATCH', { name, version: node.version })
}

export function moveNode(node: StorageNode, parentId: string | null) {
  return write<StorageNode>(nodeEndpoint(node.id), 'PATCH', { parent_id: parentId, version: node.version })
}

export function updateNodeMetadata(
  node: { id: string; version: number },
  fields: { icon?: FileIconId | null; tags?: string[]; subject_ids?: string[] },
) {
  return write<StorageNode>(nodeEndpoint(node.id), 'PATCH', { ...fields, version: node.version })
}

export function deleteNode(id: string) {
  return write<{ deletion_id: string; status: string }>(nodeEndpoint(id), 'DELETE')
}

export function setDocumentIndexed(id: string, indexed: boolean) {
  return write<{ indexed: boolean }>(
    `/storage/documents/${encodeURIComponent(id)}/indexing`,
    'PATCH',
    { indexed },
  )
}

export function getSystemFiles(signal?: AbortSignal) {
  return apiRequest('/storage/system', { signal })
    .then(readJson<{ files: SystemFile[] } | SystemFile[]>)
    .then((payload) => Array.isArray(payload) ? payload : payload.files)
}

export function getSystemFile(id: string, signal?: AbortSignal) {
  return apiRequest(`/storage/system/${encodeURIComponent(id)}`, { signal })
    .then(readJson<SystemFileContent>)
}

export function systemDownloadUrl(id: string) {
  return '/api/v1/storage/system/' + encodeURIComponent(id) + '/download'
}

export function createExport() {
  return write<{ export_id: string; status: ExportJob['status'] }>('/storage/export', 'POST')
}

export function getExport(id: string, signal?: AbortSignal) {
  return apiRequest(`/storage/export/${encodeURIComponent(id)}`, { signal })
    .then(readJson<ExportJob>)
}

export async function requestExportLink(id: string, currentPassword: string) {
  const link = await write<ExportLink>(
    `/storage/export/${encodeURIComponent(id)}/download-link`,
    'POST',
    { current_password: currentPassword },
  )
  if (!/^\/api\/v1\/storage\/export\/download\/[A-Za-z0-9_-]+$/.test(link.download_url)) {
    throw new ApiError(200, 'INVALID_RESPONSE')
  }
  return link
}
