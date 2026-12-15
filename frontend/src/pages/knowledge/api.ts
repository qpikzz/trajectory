import { ApiError, apiRequest, readJson } from '../../lib/api'
import { writeWithCsrf } from '../schedule/api'

export type QuestionFormat = 'single_choice' | 'multiple_choice' | 'short_answer' | 'free_explanation'

export interface TopicSummary {
  topic_id: string
  subject_id: string
  name: string
  mastery: number | null
  coverage: number
  next_review_at: string | null
  source_available: boolean
}

export interface MasteryTopic {
  topic_id: string
  mastery: number | null
  qualified_checks: number
  last_checked_at: string | null
  next_review_at: string | null
  review_step: number
  mastered?: boolean
}

export interface MasteryResponse {
  subjects: Array<{
    subject_id: string
    mastery: number | null
    assessed_topics: number
    total_topics: number
  }>
  topics: MasteryTopic[]
}

export interface QuestionOption {
  id: string
  text: string
}

export interface CheckQuestion {
  question_id: string
  topic_id: string
  format: QuestionFormat | string
  prompt: string
  options: QuestionOption[]
  source_quote: string
  source_document_id: string
  chunk_id?: string
}

export interface CheckSession {
  session_id: string
  status: string
  version: number
  question_count: number
  questions: CheckQuestion[]
  expires_at: string | null
  etag: string
}

export interface AnswerFeedback {
  question_id: string
  score: number
  covered_points: string[]
  missed_points: string[]
  misconceptions: string[]
}

export interface StoredFeedback extends AnswerFeedback {
  answer?: string | string[]
}

export interface MasteryUpdate extends MasteryTopic {
  mastered: boolean
}

export interface CompleteResult {
  attempt_id: string
  score: number
  mastery_updates: MasteryUpdate[]
  next_review_at: string | null
  mastered: boolean
  confirmed_plan_task_id: string | null
}

export interface AttemptSummary {
  attempt_id: string
  session_id: string
  score: number
  topic_ids: string[]
  created_at: string
}

export interface AttemptDetail extends CompleteResult {
  session_id: string
  created_at: string
  answers: Array<AnswerFeedback & { answer: string | string[] }>
}

export type SessionSource = 'manual' | 'review' | 'plan' | 'plan_mini_check'

export interface CreateSessionInput {
  topic_ids: string[]
  source: SessionSource
  plan_task_id?: string
}

const SESSION_PATH = '/knowledge-check/sessions/'
const sessionPath = (id: string) => SESSION_PATH + encodeURIComponent(id)

type RawOption = string | { id?: string; text?: string; label?: string }
type RawQuestion = Omit<CheckQuestion, 'options'> & { options?: RawOption[] }

function normalizeQuestion(question: RawQuestion): CheckQuestion {
  return {
    ...question,
    options: (question.options ?? []).map((option, index) => {
      if (typeof option === 'string') return { id: option, text: option }
      return {
        id: option.id ?? String(index),
        text: option.text ?? option.label ?? option.id ?? String(index),
      }
    }),
  }
}

export async function loadTopics(signal?: AbortSignal): Promise<TopicSummary[]> {
  const topics: TopicSummary[] = []
  const seen = new Set<string>()
  let cursor: string | null = null
  for (let page = 0; page < 50; page += 1) {
    const query: string = cursor ? '?' + new URLSearchParams({ cursor }) : ''
    const result: { topics: TopicSummary[]; next_cursor: string | null } =
      await apiRequest('/knowledge-check/topics' + query, { signal })
        .then(readJson<{ topics: TopicSummary[]; next_cursor: string | null }>)
    topics.push(...result.topics)
    if (!result.next_cursor || seen.has(result.next_cursor)) break
    seen.add(result.next_cursor)
    cursor = result.next_cursor
  }
  return topics
}

export function loadMastery(signal?: AbortSignal): Promise<MasteryResponse> {
  return apiRequest('/knowledge-check/mastery', { signal }).then(readJson<MasteryResponse>)
}

export async function createSession(input: CreateSessionInput): Promise<CheckSession> {
  const response = await writeWithCsrf('/knowledge-check/sessions', 'POST', input)
  const raw = await readJson<{
    session_id: string
    status: string
    question_count: number
    version: number
    etag?: string
  }>(response)
  const etag = response.headers.get('ETag')
    ?? raw.etag
    ?? '"knowledge:' + raw.session_id + ':' + raw.version + '"'
  return {
    session_id: raw.session_id,
    status: raw.status,
    question_count: raw.question_count,
    version: raw.version,
    questions: [],
    expires_at: null,
    etag,
  }
}

export async function loadSession(sessionId: string, signal?: AbortSignal): Promise<CheckSession> {
  const response = await apiRequest(sessionPath(sessionId), { signal })
  const raw = await readJson<Omit<CheckSession, 'etag' | 'questions'> & { questions: RawQuestion[] }>(response)
  const etag = response.headers.get('ETag')
    ?? '"knowledge:' + raw.session_id + ':' + raw.version + '"'
  return {
    ...raw,
    questions: (raw.questions ?? []).map(normalizeQuestion),
    etag,
  }
}

export async function submitAnswer(
  session: CheckSession,
  etag: string,
  questionId: string,
  answer: string | string[],
): Promise<{ answers: AnswerFeedback[]; etag: string }> {
  const response = await writeWithCsrf(
    sessionPath(session.session_id) + '/answers',
    'POST',
    { answers: [{ question_id: questionId, answer }] },
    etag,
  )
  const answers = await readJson<AnswerFeedback[]>(response)
  return {
    answers: answers.map((item) => ({
      ...item,
      covered_points: item.covered_points ?? [],
      missed_points: item.missed_points ?? [],
      misconceptions: item.misconceptions ?? [],
    })),
    etag: response.headers.get('ETag') ?? etag,
  }
}

export function completeSession(sessionId: string, etag: string): Promise<CompleteResult> {
  return writeWithCsrf(sessionPath(sessionId) + '/complete', 'POST', {}, etag)
    .then(readJson<CompleteResult>)
}

export function loadAttempts(signal?: AbortSignal): Promise<{ attempts: AttemptSummary[]; next_cursor: string | null }> {
  return apiRequest('/knowledge-check/attempts', { signal })
    .then(readJson<{ attempts: AttemptSummary[]; next_cursor: string | null }>)
}

export function loadAttemptDetail(attemptId: string, signal?: AbortSignal): Promise<AttemptDetail> {
  return apiRequest('/knowledge-check/attempts/' + encodeURIComponent(attemptId), { signal })
    .then(readJson<AttemptDetail>)
}

export interface KnowledgeErrorInfo {
  key: string
  sessionUnavailable: boolean
  limit: boolean
  conflict: boolean
  evalUnavailable: boolean
  retryAfter: number | null
}

export function knowledgeError(error: unknown): KnowledgeErrorInfo {
  const fallback: KnowledgeErrorInfo = {
    key: 'common.error.internal',
    sessionUnavailable: false,
    limit: false,
    conflict: false,
    evalUnavailable: false,
    retryAfter: null,
  }
  if (!(error instanceof ApiError)) return fallback
  const base = { ...fallback, retryAfter: error.retryAfter }
  switch (error.code) {
    case 'KNOWLEDGE_SOURCE_REQUIRED':
      return { ...base, key: 'knowledge.source_required', sessionUnavailable: true }
    case 'KNOWLEDGE_SESSION_UNAVAILABLE':
      return { ...base, key: 'knowledge.session_unavailable', sessionUnavailable: true }
    case 'KNOWLEDGE_QUESTION_INVALID':
      return { ...base, key: 'knowledge.question_unavailable', sessionUnavailable: true }
    case 'KNOWLEDGE_EVAL_LIMIT':
      return { ...base, key: 'knowledge.eval_limit', limit: true }
    case 'KNOWLEDGE_VERSION_CONFLICT':
      return { ...base, key: 'knowledge.version_conflict', conflict: true }
    case 'LLM_UNAVAILABLE':
      return { ...base, key: 'knowledge.eval_unavailable', evalUnavailable: true }
    case 'RATE_LIMITED':
      return { ...base, key: 'common.error.rate_limited', limit: true }
    case 'VALIDATION_ERROR':
      return { ...base, key: 'common.error.validation' }
    case 'NOT_FOUND':
      return { ...base, key: 'common.error.not_found', sessionUnavailable: true }
    default:
      return error.status === 404
        ? { ...base, key: 'common.error.not_found', sessionUnavailable: true }
        : base
  }
}
