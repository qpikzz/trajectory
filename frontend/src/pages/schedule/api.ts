import { clearCsrfToken, prepareAuth } from '../../auth/api'
import { ApiError, apiRequest, readJson } from '../../lib/api'

export type Parity = 'every' | 'odd' | 'even'
export type Versioned = { id: string; version: number }
export type Subject = Versioned & { name: string; priority_weight: number }
export type Semester = Versioned & { start_date: string; end_date: string; first_week_parity: Exclude<Parity, 'every'> }
export type Pattern = Versioned & {
  subject_id: string; semester_id: string; weekday: number; start_time: string; end_time: string; parity: Parity; place: string
}
export type Deadline = Versioned & { subject_id: string; title: string; local_due_at: string; weight: number }
export type Week = {
  timezone: string
  today: string
  semesters: Semester[]
  patterns: (Pattern & { date: string; week_parity: Exclude<Parity, 'every'>; conflict: boolean })[]
  deadlines: Deadline[]
}

export const subjectPath = '/curriculum/subjects'
export const semesterPath = '/schedule/semesters'
export const patternPath = '/schedule/patterns'
export const deadlinePath = '/schedule/deadlines'

export async function listSubjects(signal: AbortSignal) {
  const subjects: Subject[] = []
  let cursor: string | null = null
  do {
    const query = cursor ? '?' + new URLSearchParams({ cursor }) : ''
    const result: { subjects: Subject[]; next_cursor: string | null } =
      await apiRequest(subjectPath + query, { signal }).then(readJson<typeof result>)
    subjects.push(...result.subjects)
    cursor = result.next_cursor
  } while (cursor)
  return subjects.sort((first, second) => first.name.localeCompare(second.name))
}

export function listPatterns(signal: AbortSignal) {
  return apiRequest(patternPath, { signal }).then(readJson<{ patterns: Pattern[] }>).then((result) => result.patterns)
}

export function loadWeek(start: string, end: string, signal: AbortSignal) {
  return apiRequest('/schedule?' + new URLSearchParams({ from: start, to: end }), { signal }).then(readJson<Week>)
}

export async function writeRecord(
  path: string, body: object | undefined, record?: Versioned, method = record ? 'PATCH' : 'POST',
) {
  return writeWithCsrf(path + (record ? '/' + record.id : ''), method, body, record && '"' + record.version + '"')
}

export async function writeWithCsrf(path: string, method: string, body?: object, etag?: string) {
  const headers = new Headers()
  if (body) headers.set('Content-Type', 'application/json')
  if (etag) headers.set('If-Match', etag)
  const send = async () => {
    headers.set('X-CSRF-Token', await prepareAuth())
    return apiRequest(path, { method, headers, body: body && JSON.stringify(body) })
  }
  try {
    return await send()
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'CSRF_INVALID') throw error
    clearCsrfToken()
    return send()
  }
}

export function scheduleError(error: unknown) {
  if (!(error instanceof ApiError)) return 'schedule.error'
  switch (error.code) {
    case 'SCHEDULE_INVALID_INTERVAL': return 'schedule.invalidInterval'
    case 'SCHEDULE_TIME_AMBIGUOUS': return 'schedule.invalidTime'
    case 'SCHEDULE_VERSION_CONFLICT': return 'schedule.stale'
    case 'SUBJECT_IN_USE':
    case 'SEMESTER_IN_USE': return 'schedule.inUse'
    case 'VALIDATION_ERROR': return 'schedule.invalid'
    case 'RATE_LIMITED': return 'common.error.rate_limited'
    default: return error.code.endsWith('_LIMIT') ? 'schedule.limit' : 'schedule.error'
  }
}
