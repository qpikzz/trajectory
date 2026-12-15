import { ApiError, apiRequest, readJson } from '../../lib/api'
import { writeWithCsrf } from '../schedule/api'
import { monday, shiftDay } from '../schedule/dates'

export type TaskKind = 'study' | 'practice' | 'review' | 'check' | 'rest'
export type TaskStatus = 'todo' | 'done' | 'confirmed' | 'skipped' | 'moved'
export type TaskSource = 'system' | 'agent' | 'user'

export interface Item {
  id: string
  subject_id?: string | null
  subject_name?: string | null
  title?: string
  estimated_minutes: number
  priority_score?: number
  due_at: string | null
  reason?: string
}

export interface Task extends Item {
  plan_id?: string | null
  topic_id?: string | null
  date: string
  kind: TaskKind | string
  starts_at: string
  ends_at: string
  actual_minutes?: number | null
  is_pinned?: boolean
  status?: TaskStatus | string
  source?: TaskSource | string
  version?: number
  etag?: string
  evidence_attempt_id?: string | null
}

export interface RestWindow {
  date: string
  start: string
  end: string
}

export interface Snapshot {
  timezone: string
  horizon?: string
  tasks: Task[]
  rest_windows: RestWindow[]
  unscheduled_tasks: Item[]
  daily_max_minutes?: number
  light_day?: string
  light_day_max_minutes?: number
  break_minutes?: number
  rule_results?: { rule_id: string; passed: boolean }[]
  warnings?: string[]
}

export interface Plan extends Snapshot {
  plan_id: string | null
  version: number
  proposal_id: string | null
}

export interface Proposal extends Snapshot {
  proposal_id: string
  etag: string
  status?: string
  base_plan_version?: number
  diff: { add: Task[]; update: Task[]; remove: string[] }
}

export interface WeekBudget {
  week_start: string
  subject_id: string
  budget_minutes: number
}

export interface Milestone {
  id: string
  title: string
  due_at?: string | null
  date?: string | null
}

export interface MonthPlan {
  plan_id?: string | null
  version?: number
  timezone?: string
  horizon?: string
  tasks: Task[]
  week_budgets: WeekBudget[]
  milestones: Milestone[]
  rest_windows: RestWindow[]
  warnings?: string[]
}

export interface TaskCompletion extends Task {
  mini_check_required?: boolean
  check_session_id?: string | null
  reason?: string
}

export interface CheckOption {
  id?: string
  label?: string
  text?: string
}

export interface CheckQuestion {
  question_id: string
  topic_id?: string
  format: string
  prompt: string
  options?: Array<string | CheckOption>
  source_quote?: string
  source_document_id?: string
}

export interface CheckSession {
  session_id: string
  status: string
  version: number
  questions: CheckQuestion[]
  expires_at?: string
  etag?: string
}

export interface CheckAnswer {
  question_id: string
  answer: string | string[]
}

export interface CheckCompleteResult {
  attempt_id: string
  score: number
  mastered: boolean
  confirmed_plan_task_id: string | null
  next_review_at?: string | null
}

const proposalEndpoint = (id: string) => '/plan/proposals/' + encodeURIComponent(id)
const taskEndpoint = (id: string) => '/plan/tasks/' + encodeURIComponent(id)
const checkEndpoint = (id: string) => '/knowledge-check/sessions/' + encodeURIComponent(id)

export function taskEtag(task: Task): string {
  if (task.etag) return task.etag
  return '"' + task.id + ':' + (task.version ?? 1) + '"'
}

export async function loadPlan(from: string, to: string, signal: AbortSignal) {
  const plan = await apiRequest('/plan?' + new URLSearchParams({ from, to, view: 'week' }), { signal })
    .then(readJson<Plan>)
  let draft: Proposal | null = null
  if (plan.proposal_id) {
    try {
      draft = await apiRequest(proposalEndpoint(plan.proposal_id), { signal }).then(readJson<Proposal>)
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) throw error
    }
  }
  return { plan, draft }
}

export function loadMonth(from: string, to: string, signal: AbortSignal) {
  return apiRequest('/plan?' + new URLSearchParams({ from, to, view: 'month' }), { signal })
    .then(readJson<MonthPlan>)
}

export async function loadPlanRange(from: string, to: string, signal: AbortSignal) {
  const weeks: Array<{ start: string; end: string }> = []
  let cursor = monday(from)
  while (cursor <= to) {
    const end = shiftDay(cursor, 6)
    weeks.push({ start: cursor, end: end > to ? to : end })
    cursor = shiftDay(cursor, 7)
  }

  const parts = await Promise.all(weeks.map((week) => loadPlan(week.start, week.end, signal)))
  if (signal.aborted || !parts.length) return null

  const base = parts[0].plan
  const tasks = parts.flatMap((part) => (part.draft ?? part.plan).tasks)
  const taskIds = new Set<string>()
  const uniqueTasks = tasks.filter((task) => {
    if (taskIds.has(task.id)) return false
    taskIds.add(task.id)
    return true
  })
  const itemIds = new Set<string>()
  const unscheduled = parts
    .flatMap((part) => part.plan.unscheduled_tasks)
    .filter((item) => {
      if (itemIds.has(item.id)) return false
      itemIds.add(item.id)
      return true
    })

  return {
    plan: {
      ...base,
      tasks: uniqueTasks,
      rest_windows: parts.flatMap((part) => part.plan.rest_windows),
      unscheduled_tasks: unscheduled,
    } satisfies Plan,
    draft: parts.find((part) => part.draft)?.draft ?? null,
  }
}

export function generatePlan(from: string, to: string, baseVersion?: number) {
  return writeWithCsrf('/plan/generate', 'POST', {
    horizon: 'week',
    from,
    to,
    ...(baseVersion === undefined ? {} : { base_version: baseVersion }),
  }).then(readJson<Proposal>)
}

export function confirmPlan(draft: Proposal) {
  return writeWithCsrf(proposalEndpoint(draft.proposal_id) + '/confirm', 'POST', {}, draft.etag)
    .then(readJson<Plan>)
}

export function rejectPlan(draft: Proposal) {
  return writeWithCsrf(proposalEndpoint(draft.proposal_id) + '/reject', 'POST', {}, draft.etag)
}

export type TaskPatch = {
  starts_at?: string
  ends_at?: string
  is_pinned?: boolean
  status?: 'skipped' | 'moved'
  actual_minutes?: number | null
}

export function updateTask(task: Task, patch: TaskPatch) {
  return writeWithCsrf(taskEndpoint(task.id), 'PATCH', patch, taskEtag(task))
    .then(readJson<Task>)
}

export function completeTask(task: Task, actualMinutes?: number | null) {
  return writeWithCsrf(
    taskEndpoint(task.id) + '/complete',
    'POST',
    actualMinutes === undefined ? {} : { actual_minutes: actualMinutes },
    taskEtag(task),
  ).then(readJson<TaskCompletion>)
}

export function rollbackTask(task: Task) {
  return writeWithCsrf(taskEndpoint(task.id) + '/rollback', 'POST', {}, taskEtag(task))
    .then(readJson<Task>)
}

export function requestMiniCheck(task: Task) {
  return writeWithCsrf(taskEndpoint(task.id) + '/mini-check', 'POST', {})
    .then(readJson<{ check_session_id: string }>)
}

export async function loadCheckSession(sessionId: string, signal?: AbortSignal) {
  const response = await apiRequest(checkEndpoint(sessionId), { signal })
  const session = await readJson<CheckSession>(response)
  const etag = response.headers.get('ETag')
    ?? '"' + session.session_id + ':' + session.version + '"'
  return { ...session, etag }
}

export async function submitCheckAnswers(session: CheckSession, answers: CheckAnswer[]) {
  const response = await writeWithCsrf(
    checkEndpoint(session.session_id) + '/answers',
    'POST',
    { answers },
    session.etag,
  )
  const etag = response.headers.get('ETag')
  if (etag) session.etag = etag
  return readJson<Array<{ question_id: string; score: number }>>(response)
}

export async function completeCheck(session: CheckSession) {
  return writeWithCsrf(
    checkEndpoint(session.session_id) + '/complete',
    'POST',
    {},
    session.etag,
  ).then(readJson<CheckCompleteResult>)
}

export function planError(error: unknown): { key: string; rule?: string } {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'PLAN_STUDY_TIME_REQUIRED': return { key: 'plan.error.studyTimeRequired' }
      case 'PLAN_SUBJECT_REQUIRED': return { key: 'plan.error.subjectRequired' }
      case 'PLAN_SEMESTER_REQUIRED': return { key: 'plan.error.semesterRequired' }
      case 'PLAN_VERSION_CONFLICT': return { key: 'plan.error.stale' }
      case 'PLAN_CONSTRAINT_VIOLATION': return { key: 'plan.error.constraint', rule: error.fields?.rule_id }
      case 'PLAN_TASK_PINNED': return { key: 'plan.error.pinned' }
      case 'PLAN_MASTERY_CHECK_REQUIRED': return { key: 'plan.error.masteryCheck' }
      case 'PLAN_GENERATION_FAILED': return { key: 'plan.error.generationFailed' }
      case 'KNOWLEDGE_SOURCE_REQUIRED': return { key: 'plan.error.knowledgeSource' }
      case 'KNOWLEDGE_SESSION_UNAVAILABLE': return { key: 'plan.error.miniCheckUnavailable' }
      case 'KNOWLEDGE_QUESTION_INVALID': return { key: 'knowledge.question_unavailable' }
      case 'KNOWLEDGE_VERSION_CONFLICT': return { key: 'knowledge.version_conflict' }
      case 'KNOWLEDGE_EVAL_LIMIT': return { key: 'knowledge.eval_limit' }
      case 'LLM_UNAVAILABLE': return { key: 'knowledge.eval_unavailable' }
      case 'RATE_LIMITED': return { key: 'plan.error.rateLimited' }
      case 'NOT_FOUND': return { key: 'common.error.not_found' }
      case 'VALIDATION_ERROR': return { key: 'common.error.validation' }
    }
  }
  return { key: 'plan.error.generic' }
}

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date)
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0)
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour') % 24,
    minute: value('minute'),
  }
}

export function toZonedInput(iso: string, timeZone: string): string {
  const parts = zonedParts(new Date(iso), timeZone)
  return parts.year + '-' + pad(parts.month) + '-' + pad(parts.day)
    + 'T' + pad(parts.hour) + ':' + pad(parts.minute)
}

export function fromZonedInput(value: string, timeZone: string): string {
  const [datePart, timePart = '00:00'] = value.split('T')
  const [year, month, day] = datePart.split('-').map(Number)
  const [hour, minute] = timePart.split(':').map(Number)
  let timestamp = Date.UTC(year, month - 1, day, hour, minute)
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = zonedParts(new Date(timestamp), timeZone)
    const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute)
    const diff = asUtc - timestamp
    if (diff === 0) break
    timestamp -= diff
  }
  return new Date(timestamp).toISOString()
}
