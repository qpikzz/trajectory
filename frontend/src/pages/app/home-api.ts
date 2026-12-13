import { ApiError, apiRequest, readJson } from '../../lib/api'
import { getSummary } from '../../onboarding/api'
import { listChats, getUsage } from '../chat/chat-api'
import { loadPlan, type Task as PlanTask } from '../plan/api'
import { getProfile } from '../profile/api'
import { listSubjects, loadWeek } from '../schedule/api'
import { monday, shiftDay } from '../schedule/dates'

export const DEFAULT_TIME_ZONE = 'Europe/Moscow'

export interface StatsSummary {
  period: string
  timezone: string
  mastery_average: number | null
  assessed_topics: number | null
  total_topics: number | null
  weekly_completion: number | null
  reported_rest_adherence: number | null
  learning_streak_days: number | null
}

export interface PlanActualDay {
  date: string
  planned_minutes: number
  reported_actual_minutes: number | null
  completed_tasks: number
  confirmed_tasks: number
}

export interface PlanActual {
  days: PlanActualDay[]
}

export interface LatestNote {
  id: string
  title: string
  updated_at?: string
}

export interface WalletBalance {
  balance: number
  version: number
  currency: 'coin'
}

export interface KnowledgeTopic {
  topic_id: string
  subject_id: string
  name: string
  mastery: number | null
  coverage: number
  next_review_at: string | null
  source_available: boolean
}

export type HomePlan = Omit<Awaited<ReturnType<typeof loadPlan>>['plan'], 'tasks'> & {
  tasks: PlanTask[]
}

export type HomeWeek = Awaited<ReturnType<typeof loadWeek>>

export function isMissingEndpoint(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404
}

export function todayInTimeZone(timeZone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? ''

  return `${value('year')}-${value('month')}-${value('day')}`
}

export function weekRange(day: string) {
  const start = monday(day)
  return { start, end: shiftDay(start, 6) }
}

export function formatClock(iso: string, timeZone: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone,
  }).format(new Date(iso))
}

export function formatDay(day: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
  }).format(new Date(`${day}T12:00:00Z`))
}

export function formatWeekday(day: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(
    new Date(`${day}T12:00:00Z`),
  )
}

export function localDay(localDueAt: string) {
  return localDueAt.slice(0, 10)
}

export function localClock(localDueAt: string) {
  return localDueAt.slice(11, 16)
}

export function formatTime(iso: string | null | undefined, locale: string) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
}

export function formatShortDate(iso: string | null | undefined, locale: string) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
  }).format(date)
}

export function daysBetween(from: string, to: string) {
  const start = Date.parse(`${from}T12:00:00Z`)
  const end = Date.parse(`${to}T12:00:00Z`)
  if (Number.isNaN(start) || Number.isNaN(end)) return 0
  return Math.round((end - start) / 86_400_000)
}

export function taskDone(status: string | undefined) {
  return status === 'done' || status === 'confirmed'
}

export async function getStatsSummary(signal: AbortSignal) {
  return apiRequest('/stats/summary?period=week', { signal }).then(
    readJson<StatsSummary>,
  )
}

export async function getPlanActual(
  from: string,
  to: string,
  signal: AbortSignal,
) {
  return apiRequest(
    '/stats/plan-actual?' + new URLSearchParams({ from, to }),
    { signal },
  ).then(readJson<PlanActual>)
}

export async function getRecentNotes(signal: AbortSignal) {
  const result = await apiRequest('/notes?limit=3', { signal }).then(
    readJson<{ items: LatestNote[] }>,
  )
  return result.items
}

export async function getWallet(signal: AbortSignal) {
  return apiRequest('/wallet', { signal }).then(readJson<WalletBalance>)
}

export async function getKnowledgeTopics(signal: AbortSignal) {
  const result = await apiRequest(
    '/knowledge-check/topics?' + new URLSearchParams({ limit: '20' }),
    { signal },
  ).then(readJson<{ topics: KnowledgeTopic[]; next_cursor: string | null }>)
  return result.topics
}

export async function getHomePlan(
  from: string,
  to: string,
  signal: AbortSignal,
): Promise<HomePlan> {
  const { plan } = await loadPlan(from, to, signal)
  return plan as HomePlan
}

export async function getHomeWeek(
  from: string,
  to: string,
  signal: AbortSignal,
) {
  return loadWeek(from, to, signal)
}

export { getProfile, getSummary, getUsage, listChats, listSubjects }
