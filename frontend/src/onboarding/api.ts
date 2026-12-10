import { clearCsrfToken, prepareAuth } from '../auth/api'
import { ApiError, apiRequest, readJson } from '../lib/api'
import {
  emptyAnswers,
  type ClarificationField,
  type ClarificationQuestion,
  type CompleteResponse,
  type GoalOption,
  type InterestArea,
  type OnboardingAnswers,
  type OnboardingCatalogs,
  type OnboardingState,
  type OnboardingSummary,
  type OnboardingStatus,
  type RestartResponse,
  type SaveStepResponse,
  type StudyStatus,
  type StudyTime,
  type SummaryInterest,
  type Tone,
  type WhoType,
} from './types'

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function invalidResponse(): never {
  throw new ApiError(200, 'INVALID_RESPONSE')
}

function array<T>(
  value: unknown,
  read: (item: unknown) => T,
): T[] {
  if (!Array.isArray(value)) invalidResponse()
  return value.map(read)
}

function text(value: unknown): string {
  if (typeof value !== 'string') invalidResponse()
  return value
}

function textOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') invalidResponse()
  return value
}

function number(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalidResponse()
  return value
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null
  return number(value)
}

function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') invalidResponse()
  return value
}

function readInterestArea(value: unknown): InterestArea {
  if (!isRecord(value)) invalidResponse()
  return {
    id: text(value.id),
    slug: text(value.slug),
    name_key: text(value.name_key),
    group: text(value.group),
    sort_order: number(value.sort_order),
  }
}

function readWhoType(value: unknown): WhoType {
  if (!isRecord(value)) invalidResponse()
  return { id: text(value.id), name_key: text(value.name_key) }
}

function readStudyTime(value: unknown): StudyTime {
  if (!isRecord(value)) invalidResponse()
  return {
    id: text(value.id),
    label_key: text(value.label_key),
    min_minutes: number(value.min_minutes),
    max_minutes: numberOrNull(value.max_minutes),
    target_minutes: number(value.target_minutes),
  }
}

function readStudyStatus(value: unknown): StudyStatus {
  if (!isRecord(value)) invalidResponse()
  return { id: text(value.id), label_key: text(value.label_key) }
}

function readTone(value: unknown): Tone {
  if (!isRecord(value)) invalidResponse()
  return { id: text(value.id), label_key: text(value.label_key) }
}

function readCatalogs(value: unknown): OnboardingCatalogs {
  if (!isRecord(value)) invalidResponse()
  return {
    interest_areas: array(value.interest_areas, readInterestArea),
    who_types: array(value.who_types, readWhoType),
    study_times: array(value.study_times, readStudyTime),
    study_statuses: array(value.study_statuses, readStudyStatus),
    tones: array(value.tones, readTone),
  }
}

function readAnswers(value: unknown): OnboardingAnswers {
  if (!isRecord(value)) invalidResponse()
  const ids = value.interest_area_ids
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) {
    invalidResponse()
  }
  const goalStatus = value.goal_status
  if (goalStatus !== null && goalStatus !== 'defined' && goalStatus !== 'undefined') {
    invalidResponse()
  }
  const goalSource = value.goal_source
  if (goalSource !== null && goalSource !== 'user' && goalSource !== 'suggestion') {
    invalidResponse()
  }
  return {
    ...emptyAnswers,
    who_type: textOrNull(value.who_type),
    who_other: textOrNull(value.who_other),
    interest_area_ids: [...(ids as string[])],
    custom_interest: textOrNull(value.custom_interest),
    primary_interest_area_id: textOrNull(value.primary_interest_area_id),
    goal_text: textOrNull(value.goal_text),
    goal_status: goalStatus,
    goal_source: goalSource,
    study_time: textOrNull(value.study_time),
    study_status: textOrNull(value.study_status),
    study_comment: textOrNull(value.study_comment),
    tone: textOrNull(value.tone),
    extra_info: textOrNull(value.extra_info),
  }
}

function readStatus(value: unknown): OnboardingStatus {
  if (value !== 'not_started' && value !== 'in_progress' && value !== 'completed') {
    invalidResponse()
  }
  return value
}

function readState(value: unknown): OnboardingState {
  if (!isRecord(value)) invalidResponse()
  const pending = value.pending_clarification
  return {
    status: readStatus(value.status),
    attempt: number(value.attempt),
    current_step: number(value.current_step),
    answers: readAnswers(value.answers),
    clarification_count: number(value.clarification_count ?? 0),
    can_complete: boolean(value.can_complete),
    completed_at: textOrNull(value.completed_at),
    last_restart_at: textOrNull(value.last_restart_at),
    pending_clarification: isRecord(pending)
      ? { id: text(pending.id), text: text(pending.text), field: text(pending.field) }
      : null,
  }
}

function readSummaryInterest(value: unknown): SummaryInterest {
  if (!isRecord(value)) invalidResponse()
  return {
    interest_area_id: text(value.interest_area_id),
    slug: text(value.slug),
    name_key: textOrNull(value.name_key),
    is_primary: boolean(value.is_primary),
    custom_text: textOrNull(value.custom_text),
  }
}

function readSummary(value: unknown): OnboardingSummary {
  if (!isRecord(value)) invalidResponse()
  const goal = value.goal
  if (!isRecord(goal)) invalidResponse()
  const status = goal.status
  if (status !== 'defined' && status !== 'undefined') invalidResponse()
  return {
    goal: {
      status,
      text: textOrNull(goal.text),
      source: textOrNull(goal.source),
    },
    interests: array(value.interests, readSummaryInterest),
    primary_interest_area_id: textOrNull(value.primary_interest_area_id),
    study_time: textOrNull(value.study_time),
    study_status: textOrNull(value.study_status),
    tone: textOrNull(value.tone),
    completed_at: textOrNull(value.completed_at),
  }
}

async function mutate<T>(
  path: string,
  method: 'POST' | 'PUT',
  payload?: object,
): Promise<T> {
  const send = async () => {
    const token = await prepareAuth()
    const headers = new Headers({ 'X-CSRF-Token': token })
    if (payload !== undefined) headers.set('Content-Type', 'application/json')
    return apiRequest(path, {
      method,
      headers,
      body: payload === undefined ? undefined : JSON.stringify(payload),
    })
  }

  try {
    return await readJson<T>(await send())
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'CSRF_INVALID') throw error
    clearCsrfToken()
    return readJson<T>(await send())
  }
}

export async function getCatalogs(signal?: AbortSignal): Promise<OnboardingCatalogs> {
  const response = await apiRequest('/onboarding/catalogs', { signal })
  return readCatalogs(await readJson<unknown>(response))
}

export async function getOnboardingState(signal?: AbortSignal): Promise<OnboardingState> {
  const response = await apiRequest('/onboarding/state', { signal })
  return readState(await readJson<unknown>(response))
}

export async function saveStep(step: number, data: object): Promise<SaveStepResponse> {
  const body = await mutate<unknown>('/onboarding/answers', 'PUT', { step, data })
  if (!isRecord(body) || body.status !== 'saved') invalidResponse()
  return {
    status: 'saved',
    current_step: number(body.current_step),
    can_complete: boolean(body.can_complete),
    needs_goal_suggestions: body.needs_goal_suggestions === true,
  }
}

export async function suggestGoals(locale: string): Promise<GoalOption[]> {
  const body = await mutate<unknown>('/onboarding/goal-suggestions', 'POST', { locale })
  if (!isRecord(body)) invalidResponse()
  return array(body.suggestions, (option) => {
    if (!isRecord(option)) invalidResponse()
    return { id: text(option.id), text: text(option.text) }
  })
}

export async function askClarification(
  field: ClarificationField, input: string, locale: string,
): Promise<ClarificationQuestion | null> {
  const body = await mutate<unknown>('/onboarding/clarifications', 'POST', { field, text: input, locale })
  if (!isRecord(body)) invalidResponse()
  return boolean(body.needs_clarification)
    ? { id: text(body.clarification_id), text: text(body.question) }
    : null
}

export async function answerClarification(id: string, answer: string | null) {
  await mutate('/onboarding/clarifications/answer', 'POST', { clarification_id: id, answer })
}

export async function completeOnboarding(): Promise<CompleteResponse> {
  const body = await mutate<unknown>('/onboarding/complete', 'POST', {})
  if (!isRecord(body) || body.status !== 'completed') invalidResponse()
  return {
    status: 'completed',
    onboarding_completed_at: text(body.onboarding_completed_at),
  }
}

export async function restartOnboarding(): Promise<RestartResponse> {
  const body = await mutate<unknown>('/onboarding/restart', 'POST', {})
  if (!isRecord(body) || body.status !== 'in_progress') invalidResponse()
  return {
    status: 'in_progress',
    attempt: number(body.attempt),
    last_restart_at: text(body.last_restart_at),
  }
}

export async function getSummary(signal?: AbortSignal): Promise<OnboardingSummary> {
  const response = await apiRequest('/onboarding/summary', { signal })
  return readSummary(await readJson<unknown>(response))
}
