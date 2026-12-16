import { clearCsrfToken, prepareAuth } from '../../auth/api'
import { ApiError, apiRequest, readJson } from '../../lib/api'

export interface AdminMetrics {
  period: string
  grain: string
  registrations: number | null
  active_users: number | null
  llm_tokens: Array<{ plan: string; tokens: number }>
  errors: Array<{ code: string; count: number; suppressed?: boolean }>
  cohort_suppressed?: boolean
}

export interface AdminUser {
  id: string
  username: string
  email_masked: string
  status: 'active' | 'disabled' | 'pending' | string
  plan: 'free' | 'plus' | 'pro' | string
  created_at: string
  last_active_at: string | null
  usage_summary?: { tokens_used?: number | null; tokens_limit?: number | null } | null
}

export interface AdminUserList {
  items: AdminUser[]
  next_cursor: string | null
}

export interface ModerationItem {
  event_id: string
  kind: 'safety' | 'quarantine' | string
  category: string | null
  level: string | null
  status: string
  created_at: string
  fragment?: string | null
  reason_code?: string | null
  target_user_id?: string | null
  document_type?: string | null
  size_bytes?: number | null
}

export interface ModerationList {
  items: ModerationItem[]
  next_cursor: string | null
}

export interface AuditItem {
  id: string
  created_at: string
  actor_ref: string
  target_ref: string | null
  action: string
  result_code: string | null
  reason_code: string | null
  ip_truncated?: string | null
  metadata?: Record<string, unknown> | null
}

export interface AuditList {
  items: AuditItem[]
  next_cursor: string | null
}

export async function getMetrics(period: string, grain: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ period, grain })
  return readJson<AdminMetrics>(await apiRequest(`/admin/metrics?${query}`, { signal }))
}

export async function listUsers(q: string, cursor: string | null, signal?: AbortSignal) {
  const query = new URLSearchParams()
  if (q) query.set('q', q)
  if (cursor) query.set('cursor', cursor)
  const suffix = query.toString()
  return readJson<AdminUserList>(await apiRequest(`/admin/users${suffix ? `?${suffix}` : ''}`, { signal }))
}

export async function listModeration(
  kind: string, status: string, cursor: string | null, signal?: AbortSignal,
) {
  const query = new URLSearchParams({ kind })
  if (status) query.set('status', status)
  if (cursor) query.set('cursor', cursor)
  return readJson<ModerationList>(await apiRequest(`/admin/moderation?${query}`, { signal }))
}

export async function getModerationEvent(eventId: string, signal?: AbortSignal) {
  return readJson<ModerationItem>(await apiRequest(`/admin/moderation/${eventId}`, { signal }))
}

export async function listAudit(
  filters: { from: string; to: string; action: string; cursor: string | null },
  signal?: AbortSignal,
) {
  const query = new URLSearchParams()
  if (filters.from) query.set('from', filters.from)
  if (filters.to) query.set('to', filters.to)
  if (filters.action) query.set('action', filters.action)
  if (filters.cursor) query.set('cursor', filters.cursor)
  const suffix = query.toString()
  return readJson<AuditList>(await apiRequest(`/admin/audit${suffix ? `?${suffix}` : ''}`, { signal }))
}

export async function requestReauth(password: string, action: string, secondFactorCode?: string) {
  return rawWrite<{ reauth_token: string; expires_in: number }>('/admin/reauth', 'POST', {
    current_password: password,
    action,
    ...(secondFactorCode ? { second_factor_code: secondFactorCode } : {}),
  })
}

async function rawWrite<T = void>(
  path: string, method: 'POST' | 'PATCH' | 'DELETE', payload?: object, reauthToken?: string,
): Promise<T> {
  async function send() {
    const headers = new Headers({ 'X-CSRF-Token': await prepareAuth() })
    if (reauthToken) headers.set('X-Reauth-Token', reauthToken)
    if (payload) headers.set('Content-Type', 'application/json')
    const response = await apiRequest(path, {
      method, headers, body: payload ? JSON.stringify(payload) : undefined,
    })
    return response.status === 204 ? undefined as T : readJson<T>(response)
  }
  try {
    return await send()
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'CSRF_INVALID') throw error
    clearCsrfToken()
    return send()
  }
}

export async function blockUser(targetId: string, reason: string, token: string) {
  return rawWrite(`/admin/users/${targetId}/block`, 'POST', { reason_code: reason }, token)
}

export async function unblockUser(targetId: string, reason: string, token: string) {
  return rawWrite(`/admin/users/${targetId}/unblock`, 'POST', { reason_code: reason }, token)
}

export async function changePlan(targetId: string, plan: string, reason: string, token: string) {
  return rawWrite(`/admin/users/${targetId}/plan`, 'PATCH', { plan, reason_code: reason }, token)
}

export async function coinCorrection(
  targetId: string, sourceTransactionId: string, amount: number, reason: string, token: string,
) {
  return rawWrite(
    `/admin/users/${targetId}/coin-corrections`, 'POST',
    { source_transaction_id: sourceTransactionId, amount, reason_code: reason }, token,
  )
}

export async function clearCooldown(targetId: string, reason: string, token: string) {
  const query = new URLSearchParams({ reason_code: reason })
  return rawWrite(`/admin/users/${targetId}/safety-cooldown?${query}`, 'DELETE', undefined, token)
}

export async function removePenalty(penaltyId: string, reason: string, token: string) {
  const query = new URLSearchParams({ reason_code: reason })
  return rawWrite(`/admin/llm/penalties/${penaltyId}?${query}`, 'DELETE', undefined, token)
}

export async function reviewModeration(
  eventId: string, decision: string, reason: string, token: string,
) {
  return rawWrite(
    `/admin/moderation/${eventId}/review`, 'POST',
    { decision, reason_code: reason }, token,
  )
}

const errorKeys: Record<string, string> = {
  ADMIN_REAUTH_REQUIRED: 'admin.error.reauthRequired',
  ADMIN_REASON_REQUIRED: 'admin.error.reasonRequired',
  LAST_ADMIN: 'admin.error.lastAdmin',
  NOT_FOUND: 'admin.error.notFound',
  MODERATION_STATE_CONFLICT: 'admin.error.stateConflict',
  PLAN_INVALID: 'admin.error.planInvalid',
  COIN_CORRECTION_NOT_ALLOWED: 'admin.error.coinCorrection',
  COOLDOWN_NOT_ACTIVE: 'admin.error.cooldownInactive',
  RATE_LIMITED: 'admin.error.rateLimited',
  VALIDATION_ERROR: 'admin.error.validation',
  FORBIDDEN: 'admin.error.forbidden',
}

export function adminErrorKey(error: unknown): string {
  if (error instanceof ApiError && error.code in errorKeys) {
    return errorKeys[error.code]
  }
  return 'admin.error.server'
}
