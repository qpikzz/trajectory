import { ApiError, apiRequest, readJson } from '../../lib/api'
import { writeWithCsrf } from '../schedule/api'

export interface Item {
  id: string
  subject_name: string
  title: string
  estimated_minutes: number
  due_at: string | null
}

export interface Task extends Item {
  date: string
  starts_at: string
  ends_at: string
}

interface Snapshot {
  timezone: string
  tasks: Task[]
  rest_windows: { date: string; start: string; end: string }[]
  unscheduled_tasks: Item[]
  daily_max_minutes?: number
  light_day?: string
  light_day_max_minutes?: number
  break_minutes?: number
}

export interface Plan extends Snapshot {
  plan_id: string | null
  version: number
  proposal_id: string | null
}

export interface Proposal extends Snapshot {
  proposal_id: string
  etag: string
  diff: { add: Task[]; update: Task[]; remove: string[] }
}

const proposalEndpoint = (id: string) => '/plan/proposals/' + encodeURIComponent(id)

export async function loadPlan(from: string, to: string, signal: AbortSignal) {
  const plan = await apiRequest('/plan?' + new URLSearchParams({ from, to, view: 'week' }), { signal }).then(readJson<Plan>)
  const draft = plan.proposal_id
    ? await apiRequest(proposalEndpoint(plan.proposal_id), { signal }).then(readJson<Proposal>)
    : null
  return { plan, draft }
}

export function generatePlan(from: string, to: string, base_version: number) {
  return writeWithCsrf('/plan/generate', 'POST', { horizon: 'week', from, to, base_version }).then(readJson<Proposal>)
}

export function confirmPlan(draft: Proposal) {
  return writeWithCsrf(proposalEndpoint(draft.proposal_id) + '/confirm', 'POST', {}, draft.etag).then(readJson<Plan>)
}

export function rejectPlan(draft: Proposal) {
  return writeWithCsrf(proposalEndpoint(draft.proposal_id) + '/reject', 'POST', {}, draft.etag)
}

export function planError(error: unknown): { key: string; rule?: string } {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'PLAN_STUDY_TIME_REQUIRED': return { key: 'weeklyPlan.studyTimeRequired' }
      case 'PLAN_SUBJECT_REQUIRED': return { key: 'weeklyPlan.subjectRequired' }
      case 'PLAN_SEMESTER_REQUIRED': return { key: 'weeklyPlan.semesterRequired' }
      case 'PLAN_VERSION_CONFLICT': return { key: 'weeklyPlan.stale' }
      case 'PLAN_CONSTRAINT_VIOLATION': return { key: 'weeklyPlan.constraint', rule: error.fields?.rule_id }
      case 'RATE_LIMITED': return { key: 'common.error.rate_limited' }
    }
  }
  return { key: 'schedule.error' }
}
