import { useEffect, useRef, useState } from 'react'
import { clearCsrfToken, prepareAuth } from '../../auth/api'
import type { Locale } from '../../i18n/catalog'
import { ApiError, apiRequest, readJson } from '../../lib/api'
import type { ThemeMode } from '../../theme/theme-storage'

export interface Preferences {
  theme: ThemeMode
  locale: Locale
  timezone: string
  tone: string | null
  study_time: string | null
}

export interface Session {
  id: string
  current: boolean
  user_agent: { browser: string; os: string; device: string }
  last_seen_at: string
  ip_truncated: string | null
}

export interface Deletion {
  status: 'none' | 'scheduled' | 'running' | 'cancelled'
  execute_after: string | null
  cancelable: boolean
}

export const deletionPath = '/privacy/deletion'

export function get<T>(path: string, signal?: AbortSignal) {
  return apiRequest(path, { signal }).then(readJson<T>)
}

export async function write<T = void>(path: string, method: 'PUT' | 'PATCH' | 'POST' | 'DELETE', payload?: object) {
  async function send() {
    const headers = new Headers({ 'X-CSRF-Token': await prepareAuth() })
    if (payload) headers.set('Content-Type', 'application/json')
    const response = await apiRequest(path, { method, headers, body: JSON.stringify(payload) })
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

const errors: Record<string, string> = {
  SETTING_INVALID: 'settings.invalid',
  VALIDATION_ERROR: 'settings.invalid',
  INVALID_CREDENTIALS: 'auth.error.invalid_credentials',
  EMAIL_INVALID: 'auth.error.email_invalid',
  EMAIL_DOMAIN_NOT_ALLOWED: 'auth.error.email_domain_not_allowed',
  EMAIL_UNAVAILABLE: 'settings.emailUnavailable',
  EMAIL_CHANGE_CODE_INVALID: 'auth.error.code_invalid',
  EMAIL_CHANGE_EXPIRED: 'auth.error.challenge_invalid',
  EMAIL_CHANGE_REQUIRES_VERIFIED_EMAIL: 'settings.verifyEmail',
  DISPLAY_NAME_INVALID: 'auth.error.display_name_invalid',
  PASSWORD_MISMATCH: 'auth.error.password_mismatch',
  PASSWORD_WEAK: 'auth.error.password_weak',
  CONSENT_VERSION_OUTDATED: 'auth.error.consent_version_outdated',
  DELETION_CANCEL_EXPIRED: 'privacy.cancelExpired',
  DELETION_REAUTH_REQUIRED: 'privacy.invalidCode',
  DELETION_CONFIGURATION_REQUIRED: 'privacy.unavailable',
  DELETION_ALREADY_RUNNING: 'privacy.running',
  CODE_INVALID: 'auth.error.code_invalid',
  CODE_ATTEMPTS_EXCEEDED: 'auth.error.code_attempts_exceeded',
  CHALLENGE_INVALID: 'auth.error.challenge_invalid',
  RATE_LIMITED: 'auth.error.rate_limited',
}

export function errorKey(error: unknown) {
  return error instanceof ApiError && errors[error.code] || 'settings.failure'
}

// A write must only run once while its confirmation is pending.
export function useAction() {
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  async function run(action: () => Promise<void>, success = '') {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setMessage('')
    try {
      await action()
      setFailed(false)
      setMessage(success)
    } catch (error) {
      setFailed(true)
      setMessage(errorKey(error))
    } finally {
      locked.current = false
      setBusy(false)
    }
  }
  return { busy, message, failed, run, clear: () => setMessage('') }
}

export function useResource<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ load: typeof load; data?: T; error?: string }>()
  useEffect(() => {
    const request = new AbortController()
    void load(request.signal).then(
      (data) => { if (!request.signal.aborted) setResult({ load, data }) },
      (error) => { if (!request.signal.aborted) setResult({ load, error: errorKey(error) }) },
    )
    return () => request.abort()
  }, [load, revision])
  return {
    ...(result?.load === load ? result : {}),
    retry: () => { setResult(undefined); setRevision((value) => value + 1) },
  }
}
