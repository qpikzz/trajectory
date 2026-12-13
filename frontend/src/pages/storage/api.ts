import { clearCsrfToken, prepareAuth } from '../../auth/api'
import { ApiError, apiRequest, readJson } from '../../lib/api'

export type DocumentStatus = 'uploaded' | 'scanning' | 'parsing' | 'ready' | 'failed' | 'quarantined'

export interface StorageNode {
  id: string
  kind: 'folder' | 'note' | 'document'
  name: string | null
  name_key: string | null
  status: DocumentStatus | null
  size_bytes: number
  version: number
  is_system: boolean
  document_id?: string
  note_id?: string
}

export interface Quota {
  limit_bytes: number
  used_bytes: number
  reserved_bytes: number
  upload_allowed: boolean
}

export function getStorageNodes(parentId: string | undefined, signal: AbortSignal) {
  const query = parentId ? '?' + new URLSearchParams({ parent_id: parentId }) : ''
  return apiRequest('/storage/tree' + query, { signal }).then(readJson<{ nodes: StorageNode[] }>)
}

export async function getStorage(parentId: string | undefined, signal: AbortSignal) {
  const [tree, quota] = await Promise.all([
    getStorageNodes(parentId, signal),
    getStorageQuota(signal),
  ])
  return { nodes: tree.nodes, quota }
}

export function getStorageQuota(signal: AbortSignal) {
  return apiRequest('/storage/quota', { signal }).then(readJson<Quota>)
}

export function getDocumentStatus(id: string, signal: AbortSignal) {
  return apiRequest(`/storage/documents/${encodeURIComponent(id)}`, { signal })
    .then(readJson<{ status: DocumentStatus }>)
}

export async function uploadDocument(file: File, parentId: string | undefined, signal: AbortSignal) {
  const send = async () => {
    const body = new FormData()
    body.set('file', file)
    body.set('document_type', 'other')
    if (parentId) body.set('parent_id', parentId)
    return apiRequest('/storage/documents', {
      method: 'POST',
      signal,
      body,
      headers: {
        'X-CSRF-Token': await prepareAuth(),
        'X-Document-Size': String(file.size),
      },
    })
  }
  try {
    await send()
  } catch (error) {
    if (signal.aborted || !(error instanceof ApiError) || error.code !== 'CSRF_INVALID') throw error
    clearCsrfToken()
    await send()
  }
}
