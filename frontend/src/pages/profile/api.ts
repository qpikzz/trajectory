import { clearCsrfToken, prepareAuth } from '../../auth/api'
import { ApiError, apiRequest, readJson } from '../../lib/api'

export const avatarIds = ['avatar_1', 'avatar_2', 'avatar_3', 'avatar_4'] as const
export type AvatarId = (typeof avatarIds)[number]
export type Plan = 'free' | 'plus' | 'pro'
export type PlanBadge = 'plus' | 'pro' | null
export type PrivacyMode = 'private' | 'link'
export type CosmeticType = 'theme' | 'background' | 'frame'

export interface Interest {
  interest_area_id: string
  slug: string
  name_key: string | null
  group: string | null
  is_primary: boolean
  custom_text: string | null
}

export interface ShowcaseItem {
  achievement_id: string
  title_key: string
  icon: string
  earned_at: string
  position: number
}

export interface Profile {
  username: string
  display_name: string
  avatar_id: AvatarId
  theme_id: string
  background_id: string | null
  frame_id: string | null
  privacy_mode: PrivacyMode
  share_url: string | null
  plan: Plan
  plan_badge: PlanBadge
  interests: Interest[]
  primary_interest_area_id: string | null
  showcase: ShowcaseItem[]
  achievements_available_count: number
  username_next_change_at: string | null
}

export interface EarnedAchievement {
  id: string
  title_key: string
  icon: string
  earned_at: string
}

export interface ThemeCatalogItem {
  id: string
  name_key: string
  background_token: string
  accent_token: string
  frame_token: string
  required_plan: Exclude<Plan, 'free'> | null
}

export interface AvatarCatalogItem {
  id: AvatarId
  asset_path: string
  alt_text_key: string
}

export interface WalletCatalogItem {
  id: string
  item_type: CosmeticType
  name_key: string
  description_key: string
  asset_key: string
  profile_asset_id: string | null
  coin_price: number | null
  plan_exclusive: Exclude<Plan, 'free'> | null
  availability: string
  owned: boolean
}

export interface ShareLink {
  share_url: string
  created_at: string
  visible_fields: string[]
  consent_id: string
  consent_version: string
}

export interface UsernameChange {
  username: string
  username_next_change_at: string | null
}

export interface PublicInterest {
  slug: string
  name_key: string | null
  is_primary: boolean
  custom_text: string | null
}

export interface PublicShowcaseItem {
  achievement_id: string
  title_key: string
  icon: string
  earned_at: string
}

export interface PublicProfile {
  avatar_id: AvatarId
  display_name: string
  username: string
  interests: PublicInterest[]
  theme_id: string
  background_id: string | null
  frame_id: string | null
  showcase: PublicShowcaseItem[]
  plan_badge: PlanBadge
}

export type ProfileChanges = Partial<{
  display_name: string
  avatar_id: AvatarId
  theme_id: string
  background_id: string | null
  frame_id: string | null
  showcase_achievement_ids: string[]
}>

function fail(status = 200): never {
  throw new ApiError(status, 'INVALID_RESPONSE')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isPlan(value: unknown): value is Plan {
  return value === 'free' || value === 'plus' || value === 'pro'
}

function isPlanBadge(value: unknown): value is PlanBadge {
  return value === null || value === 'plus' || value === 'pro'
}

function isPlanExclusive(value: unknown): value is Exclude<Plan, 'free'> | null {
  return value === null || value === 'plus' || value === 'pro'
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function isInterest(value: unknown): value is Interest {
  return isRecord(value)
    && typeof value.interest_area_id === 'string'
    && typeof value.slug === 'string'
    && isNullableString(value.name_key)
    && isNullableString(value.group)
    && typeof value.is_primary === 'boolean'
    && isNullableString(value.custom_text)
}

function isShowcaseItem(value: unknown): value is ShowcaseItem {
  return isRecord(value)
    && typeof value.achievement_id === 'string'
    && typeof value.title_key === 'string'
    && typeof value.icon === 'string'
    && typeof value.earned_at === 'string'
    && typeof value.position === 'number'
}

function isAchievement(value: unknown): value is EarnedAchievement {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.title_key === 'string'
    && typeof value.icon === 'string'
    && typeof value.earned_at === 'string'
}

function isTheme(value: unknown): value is ThemeCatalogItem {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.name_key === 'string'
    && typeof value.background_token === 'string'
    && typeof value.accent_token === 'string'
    && typeof value.frame_token === 'string'
    && isPlanExclusive(value.required_plan)
}

function isAvatar(value: unknown): value is AvatarCatalogItem {
  return isRecord(value)
    && avatarIds.includes(value.id as AvatarId)
    && typeof value.asset_path === 'string'
    && typeof value.alt_text_key === 'string'
}

function isWalletItem(value: unknown): value is WalletCatalogItem {
  return isRecord(value)
    && typeof value.id === 'string'
    && (value.item_type === 'theme' || value.item_type === 'background' || value.item_type === 'frame')
    && typeof value.name_key === 'string'
    && typeof value.description_key === 'string'
    && typeof value.asset_key === 'string'
    && isNullableString(value.profile_asset_id)
    && (value.coin_price === null || typeof value.coin_price === 'number')
    && isPlanExclusive(value.plan_exclusive)
    && typeof value.availability === 'string'
    && typeof value.owned === 'boolean'
}

function readProfile(body: unknown, status: number): Profile {
  if (!isRecord(body)
    || typeof body.username !== 'string'
    || typeof body.display_name !== 'string'
    || !avatarIds.includes(body.avatar_id as AvatarId)
    || typeof body.theme_id !== 'string'
    || !isNullableString(body.background_id)
    || !isNullableString(body.frame_id)
    || (body.privacy_mode !== 'private' && body.privacy_mode !== 'link')
    || !isNullableString(body.share_url)
    || !isPlan(body.plan)
    || !isPlanBadge(body.plan_badge)
    || !Array.isArray(body.interests) || !body.interests.every(isInterest)
    || !isNullableString(body.primary_interest_area_id)
    || !Array.isArray(body.showcase) || !body.showcase.every(isShowcaseItem)
    || typeof body.achievements_available_count !== 'number'
    || !isNullableString(body.username_next_change_at)) {
    fail(status)
  }
  return body as unknown as Profile
}

function readPublicProfile(body: unknown, status: number): PublicProfile {
  const allowed = new Set([
    'avatar_id', 'display_name', 'username', 'interests', 'theme_id',
    'background_id', 'frame_id', 'showcase', 'plan_badge',
  ])
  if (!isRecord(body) || Object.keys(body).some((key) => !allowed.has(key))
    || !avatarIds.includes(body.avatar_id as AvatarId)
    || typeof body.display_name !== 'string'
    || typeof body.username !== 'string'
    || !Array.isArray(body.interests) || !body.interests.every((item) => isRecord(item)
      && typeof item.slug === 'string'
      && isNullableString(item.name_key)
      && typeof item.is_primary === 'boolean'
      && isNullableString(item.custom_text))
    || typeof body.theme_id !== 'string'
    || !isNullableString(body.background_id)
    || !isNullableString(body.frame_id)
    || !Array.isArray(body.showcase) || !body.showcase.every((item) => isRecord(item)
      && typeof item.achievement_id === 'string'
      && typeof item.title_key === 'string'
      && typeof item.icon === 'string'
      && typeof item.earned_at === 'string')
    || !isPlanBadge(body.plan_badge)) {
    fail(status)
  }
  return body as unknown as PublicProfile
}

async function mutate(path: string, method: 'POST' | 'DELETE' | 'PATCH', body: unknown, signal: AbortSignal) {
  const send = async () => apiRequest(path, {
    method,
    signal,
    headers: {
      'X-CSRF-Token': await prepareAuth(),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

  try {
    return await send()
  } catch (error) {
    if (signal.aborted || !(error instanceof ApiError) || error.code !== 'CSRF_INVALID') throw error
    clearCsrfToken()
    return send()
  }
}

export async function getProfile(signal: AbortSignal): Promise<Profile> {
  const response = await apiRequest('/profile/me', { signal })
  return readProfile(await readJson(response), response.status)
}

export async function saveProfile(changes: ProfileChanges, signal: AbortSignal): Promise<Profile> {
  const response = await mutate('/profile/me', 'PATCH', changes, signal)
  return readProfile(await readJson(response), response.status)
}

export async function getThemes(signal: AbortSignal): Promise<ThemeCatalogItem[]> {
  const response = await apiRequest('/profile/themes', { signal })
  const body = await readJson<unknown>(response)
  if (!isRecord(body) || !Array.isArray(body.themes) || !body.themes.every(isTheme)) fail(response.status)
  return body.themes as ThemeCatalogItem[]
}

export async function getAvatars(signal: AbortSignal): Promise<AvatarCatalogItem[]> {
  const response = await apiRequest('/profile/avatars', { signal })
  const body = await readJson<unknown>(response)
  if (!isRecord(body) || !Array.isArray(body.avatars) || !body.avatars.every(isAvatar)) fail(response.status)
  return body.avatars as AvatarCatalogItem[]
}

export async function getWalletCatalog(type: CosmeticType, signal: AbortSignal): Promise<WalletCatalogItem[]> {
  const response = await apiRequest('/wallet/catalog?type=' + encodeURIComponent(type), { signal })
  const body = await readJson<unknown>(response)
  if (!isRecord(body) || !Array.isArray(body.items) || !body.items.every(isWalletItem)) fail(response.status)
  return body.items as WalletCatalogItem[]
}

export async function getEarnedAchievements(signal: AbortSignal): Promise<EarnedAchievement[]> {
  const response = await apiRequest('/profile/me/achievements', { signal })
  const body = await readJson<unknown>(response)
  if (!isRecord(body) || !Array.isArray(body.achievements) || !body.achievements.every(isAchievement)) {
    fail(response.status)
  }
  return body.achievements as EarnedAchievement[]
}

export async function changeUsername(username: string, signal: AbortSignal): Promise<UsernameChange> {
  const response = await mutate('/profile/me/username', 'POST', { username }, signal)
  const body = await readJson<unknown>(response)
  if (!isRecord(body) || typeof body.username !== 'string' || !isNullableString(body.username_next_change_at)) {
    fail(response.status)
  }
  return body as unknown as UsernameChange
}

function readShareLink(body: unknown, status: number): ShareLink {
  if (!isRecord(body)
    || typeof body.share_url !== 'string'
    || typeof body.created_at !== 'string'
    || !Array.isArray(body.visible_fields) || !body.visible_fields.every((item) => typeof item === 'string')
    || typeof body.consent_id !== 'string'
    || typeof body.consent_version !== 'string') {
    fail(status)
  }
  return body as unknown as ShareLink
}

export async function createShareLink(signal: AbortSignal): Promise<ShareLink> {
  const response = await mutate('/profile/me/share-link', 'POST', { confirm_visible_fields: true }, signal)
  return readShareLink(await readJson(response), response.status)
}

export async function revokeShareLink(signal: AbortSignal): Promise<void> {
  await mutate('/profile/me/share-link', 'DELETE', undefined, signal)
}

export async function getPublicProfile(token: string, signal: AbortSignal): Promise<PublicProfile> {
  const response = await apiRequest('/public/profiles/' + encodeURIComponent(token), { signal })
  return readPublicProfile(await readJson(response), response.status)
}

export async function getPublicSharingVersion(locale: string, signal: AbortSignal): Promise<string | null> {
  try {
    const response = await apiRequest(
      '/privacy/documents/public_profile_sharing?' + new URLSearchParams({ locale }),
      { signal },
    )
    const body = await readJson<unknown>(response)
    if (isRecord(body) && typeof body.version === 'string' && body.version !== 'demo-draft') return body.version
  } catch {
    return null
  }
  return null
}

export function planRank(plan: Plan): number {
  return plan === 'pro' ? 2 : plan === 'plus' ? 1 : 0
}

export function formatProfileDate(value: string | null, locale: string): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date)
}
