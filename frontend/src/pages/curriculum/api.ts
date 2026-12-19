import { clearCsrfToken, prepareAuth } from '../../auth/api'
import { ApiError, apiRequest, readJson } from '../../lib/api'

export type ImportType = 'plan' | 'rpd' | 'textbook' | 'schedule_image' | 'other'
export type ImportStatus = 'proposed' | 'failed' | 'confirmed' | 'parsing'

export interface CurriculumProposal {
  proposal_id: string
  subject_name: string
  hours: number | null
  assessment: string | null
  semester_label: string | null
  source_fragment: string | null
  confidence: number
  priority_weight: number | null
  decision: 'accepted' | 'edited' | 'rejected' | 'pending'
  version: number
  topics: { name: string; source_fragment?: string | null }[]
}

export interface CurriculumImport {
  import_id: string
  status: ImportStatus
  parser_version?: string
  from_cache?: boolean
  failure_code?: string | null
  proposals: CurriculumProposal[]
}

async function write<T>(path: string, method: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const send = async () => apiRequest(path, {
    method,
    signal,
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': await prepareAuth() },
    body: JSON.stringify(body),
  }).then(readJson<T>)
  try {
    return await send()
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'CSRF_INVALID') throw error
    clearCsrfToken()
    return send()
  }
}

export function createImport(documentId: string, type: ImportType, signal?: AbortSignal) {
  return write<{ import_id: string; status: ImportStatus; from_cache: boolean }>(
    '/curriculum/imports', 'POST', { document_id: documentId, type }, signal,
  )
}

export function getImport(id: string, signal?: AbortSignal) {
  return apiRequest(`/curriculum/imports/${encodeURIComponent(id)}`, { signal }).then(readJson<CurriculumImport>)
}

export function updateProposal(id: string, proposal: CurriculumProposal, signal?: AbortSignal) {
  return write<CurriculumProposal>(`/curriculum/imports/${encodeURIComponent(id)}/proposal`, 'PATCH', {
    proposal_id: proposal.proposal_id,
    subject_name: proposal.subject_name,
    decision: proposal.decision,
    priority_weight: proposal.priority_weight,
    topics: proposal.topics,
  }, signal)
}

export function confirmImport(id: string, proposals: CurriculumProposal[], signal?: AbortSignal) {
  return write<{ subjects: { id: string; name: string }[]; already_confirmed: boolean }>(
    `/curriculum/imports/${encodeURIComponent(id)}/confirm`, 'POST', {
      accepted_proposal_ids: proposals.filter((item) => item.decision !== 'rejected').map((item) => item.proposal_id),
      rejected_proposal_ids: proposals.filter((item) => item.decision === 'rejected').map((item) => item.proposal_id),
      priority_weights: Object.fromEntries(proposals
        .filter((item) => item.priority_weight !== null)
        .map((item) => [item.proposal_id, item.priority_weight])),
    }, signal,
  )
}
