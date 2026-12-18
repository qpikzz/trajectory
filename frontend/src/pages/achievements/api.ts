import { apiRequest, readJson } from '../../lib/api'

export interface AchievementCatalogItem {
  id: string
  key: string
  title_key: string
  description_key: string
  icon_key: string
  reward_coins: number
  progress_hint_key: string | null
}

export interface EarnedAchievement {
  id: string
  achievement_id: string
  key: string
  title_key: string
  icon_key: string
  earned_at: string
  evidence_type: string
}

export interface AchievementProgress {
  total_xp: number
  level: number
  status_key: string
  next_level_xp: number | null
  earned_count: number
  version: number
}

export interface WalletBalance {
  balance: number
}

export async function getAchievements(signal: AbortSignal) {
  const [catalog, earned, progress, wallet] = await Promise.all([
    apiRequest('/achievements/catalog', { signal }).then(readJson<{ items: AchievementCatalogItem[] }>),
    apiRequest('/achievements/me', { signal }).then(readJson<{ items: EarnedAchievement[]; next_cursor: string | null }>),
    apiRequest('/achievements/me/progress', { signal }).then(readJson<AchievementProgress>),
    apiRequest('/wallet', { signal }).then(readJson<WalletBalance>),
  ])
  return { catalog: catalog.items, earned: earned.items, progress, wallet }
}
