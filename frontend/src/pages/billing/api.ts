import type { UserPlan } from '../../auth/types'
import { ApiError, apiRequest, readJson } from '../../lib/api'
import { getUsage } from '../chat/chat-api'

const plans: UserPlan[] = ['free', 'plus', 'pro']
export const numericLimits = [
  'daily_tokens', 'monthly_tokens', 'extra_chats', 'storage_bytes', 'max_file_bytes',
  'indexing_budget', 'exports_per_hour', 'export_max_bytes',
] as const
export type Limit = typeof numericLimits[number]
export type Plan = Record<Limit, number> & {
  id: UserPlan
  model_class: 'basic' | 'standard' | 'advanced'
}

interface Matrix {
  plans: Plan[]
  version: string
  payment_status: 'payment_in_development'
}

export interface MyPlan {
  plan: UserPlan
  usage: {
    tokens_used: number | null
    tokens_limit: number | null
    storage_used_bytes: number
    storage_limit_bytes: number
    extra_chats_used: number
    extra_chats_limit: number
  }
  reset?: string | null
}

function positive(value: number) {
  return Number.isSafeInteger(value) && value > 0
}

export async function getMatrix(signal: AbortSignal) {
  const result = await readJson<Matrix>(await apiRequest('/billing/plans', { signal }))
  if (!result.version || result.payment_status !== 'payment_in_development' || !Array.isArray(result.plans)
    || result.plans.length !== plans.length || !plans.every((id) => result.plans.some((plan) => plan.id === id))
    || !result.plans.every((plan) => ['basic', 'standard', 'advanced'].includes(plan.model_class)
      && numericLimits.every((key) => positive(plan[key])))) {
    throw new ApiError(200, 'PLAN_CONFIG_INVALID')
  }
  return result
}

export async function getMyPlan(signal: AbortSignal): Promise<MyPlan> {
  const [result, tokens] = await Promise.all([
    apiRequest('/billing/me', { signal }).then(readJson<MyPlan>),
    getUsage(signal).catch(() => null),
  ])
  const { usage } = result
  // Older PostgreSQL deployments returned SUM(bigint) as a decimal string.
  const bytes: unknown = usage.storage_used_bytes
  if (typeof bytes === 'string' && /^\d+$/.test(bytes)) usage.storage_used_bytes = Number(bytes)
  const quantities = [usage.extra_chats_used, usage.storage_used_bytes]
  if (usage.tokens_used !== null) quantities.push(usage.tokens_used)
  if (!plans.includes(result.plan) || !positive(usage.extra_chats_limit) || !positive(usage.storage_limit_bytes)
    || !quantities.every((v) => Number.isSafeInteger(v) && v >= 0)
    || (usage.tokens_used === null) !== (usage.tokens_limit === null)
    || (usage.tokens_limit !== null && !positive(usage.tokens_limit))) {
    throw new ApiError(200, 'INVALID_RESPONSE')
  }
  return { ...result, reset: tokens?.plan === result.plan ? tokens.reset_at : null }
}
