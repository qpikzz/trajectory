import { ApiError, apiRequest, readJson } from '../lib/api'
import type { AuthUser } from './types'

interface ApiUser {
  id: string
  username: string
  display_name: string
  role: AuthUser['role']
  plan: AuthUser['plan']
  onboarding_completed: boolean
}

type LoginResult =
  | { status: 'authenticated'; user: AuthUser }
  | { status: '2fa_required' }

export interface RegistrationRequest {
  age_token: string
  email: string
  username: string
  display_name: string
  password: string
  password_confirm: string
  pd_consent: boolean
  terms_accepted: boolean
  pd_document_version: string | null
  terms_document_version: string | null
  test_registration?: boolean
  ai_provider_consent: boolean
  ai_provider_document_version: string | null
  honeypot: string
}

let csrfToken: Promise<string> | undefined

export function clearCsrfToken() {
  csrfToken = undefined
}

export function prepareAuth(): Promise<string> {
  if (!csrfToken) {
    csrfToken = apiRequest('/auth/csrf')
      .then(readJson<{ csrf_token: string }>)
      .then((body) => {
        if (typeof body.csrf_token !== 'string' || !body.csrf_token) {
          throw new ApiError(200, 'INVALID_RESPONSE')
        }
        return body.csrf_token
      })
    const pending = csrfToken
    void pending.catch(() => {
      if (csrfToken === pending) clearCsrfToken()
    })
  }
  return csrfToken
}

async function postAuth(path: string, payload?: object): Promise<Response> {
  const send = async () => {
    const token = await prepareAuth()
    const headers = new Headers({ 'X-CSRF-Token': token })
    if (payload) headers.set('Content-Type', 'application/json')
    return apiRequest('/auth' + path, { method: 'POST', headers, body: JSON.stringify(payload) })
  }
  try {
    return await send()
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'CSRF_INVALID') throw error
    clearCsrfToken()
    return send()
  }
}

function readUser(user: ApiUser): AuthUser {
  if (
    !user || typeof user.id !== 'string' || typeof user.username !== 'string'
    || typeof user.display_name !== 'string' || typeof user.onboarding_completed !== 'boolean'
    || !['admin', 'user'].includes(user.role) || !['free', 'plus', 'pro'].includes(user.plan)
  ) {
    throw new ApiError(200, 'INVALID_RESPONSE')
  }
  return {
    id: user.id,
    username: user.username,
    displayName: user.display_name,
    role: user.role,
    plan: user.plan,
    onboardingCompleted: user.onboarding_completed,
  }
}

export async function getSessionUser(signal?: AbortSignal): Promise<AuthUser> {
  const response = await apiRequest('/auth/me', { signal })
  return readUser((await readJson<{ user: ApiUser }>(response)).user)
}

export async function loginWithPassword(identifier: string, password: string): Promise<LoginResult> {
  const result = await readJson<{ status: string; user: ApiUser }>(
    await postAuth('/login', { identifier, password }),
  )
  if (result.status === '2fa_required') return { status: result.status }
  if (result.status !== 'authenticated') throw new ApiError(200, 'INVALID_RESPONSE')
  clearCsrfToken()
  return { status: result.status, user: readUser(result.user) }
}

export async function logout() {
  try {
    await postAuth('/logout')
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error
  } finally {
    clearCsrfToken()
  }
}

export async function checkAge(value: string) {
  const body = await readJson<{ eligible: boolean; age_token: string; test_registration_enabled?: boolean }>(
    await postAuth('/age-check', { birth_date: value }),
  )
  if (!body.eligible || typeof body.age_token !== 'string' || !body.age_token) {
    throw new ApiError(200, 'INVALID_RESPONSE')
  }
  return { token: body.age_token, testRegistration: body.test_registration_enabled === true }
}

export async function getUsernameAvailability(username: string, signal?: AbortSignal): Promise<boolean> {
  const query = new URLSearchParams({ username })
  const body = await readJson<{ available: boolean }>(
    await apiRequest('/auth/username-availability?' + query, { signal }),
  )
  if (typeof body.available !== 'boolean') throw new ApiError(200, 'INVALID_RESPONSE')
  return body.available
}

export type RegistrationResult =
  | { status: 'pending_verification' }
  | { status: 'registered'; user: AuthUser }

export async function registerAccount(payload: RegistrationRequest): Promise<RegistrationResult> {
  const body = await readJson<{ status: string; user?: ApiUser }>(await postAuth('/register', payload))
  if (body.status === 'registered') {
    if (!body.user) throw new ApiError(202, 'INVALID_RESPONSE')
    clearCsrfToken()
    return { status: 'registered', user: readUser(body.user) }
  }
  if (body.status !== 'pending_verification') throw new ApiError(202, 'INVALID_RESPONSE')
  return { status: 'pending_verification' }
}
