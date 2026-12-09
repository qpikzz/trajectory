interface ApiErrorBody {
  error?: {
    code?: string
    fields?: Record<string, string> | null
  }
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly fields: Record<string, string> | null
  readonly retryAfter: number | null

  constructor(
    status: number,
    code: string,
    fields: Record<string, string> | null = null,
    retryAfter: number | null = null,
  ) {
    super(code)
    this.status = status
    this.code = code
    this.fields = fields
    this.retryAfter = retryAfter
  }
}

function retrySeconds(value: string | null) {
  if (!value) return null
  const seconds = /^\d+$/.test(value)
    ? Number(value)
    : (Date.parse(value) - Date.now()) / 1000
  return Number.isFinite(seconds) ? Math.max(0, Math.ceil(seconds)) : null
}

export async function apiRequest(path: string, options?: RequestInit): Promise<Response> {
  const headers = new Headers(options?.headers)
  if (!headers.has('Accept')) headers.set('Accept', 'application/json')
  const response = await fetch('/api/v1' + path, {
    ...options,
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
  })
  if (!response.ok) {
    const body: ApiErrorBody | null = await response.json().catch(() => null)
    throw new ApiError(
      response.status,
      body?.error?.code ?? 'REQUEST_FAILED',
      body?.error?.fields ?? null,
      retrySeconds(response.headers.get('Retry-After')),
    )
  }
  return response
}

export async function readJson<T>(response: Response): Promise<T> {
  try {
    return await response.json() as T
  } catch {
    throw new ApiError(response.status, 'INVALID_RESPONSE')
  }
}
