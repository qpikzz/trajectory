import { ApiError } from '../../lib/api'

const keys: Record<string, string> = {
  DISPLAY_NAME_INVALID: 'profile.display_name_invalid',
  AVATAR_INVALID: 'profile.avatar_invalid',
  THEME_INVALID: 'profile.theme_invalid',
  THEME_PREMIUM_REQUIRED: 'profile.theme_premium_required',
  PROFILE_ITEM_UNAVAILABLE: 'profile.error.item_unavailable',
  SHOWCASE_LIMIT_EXCEEDED: 'profile.showcase.limit_exceeded',
  ACHIEVEMENT_NOT_EARNED: 'profile.achievement_not_earned',
  RATE_LIMITED: 'common.error.rate_limited',
  USERNAME_INVALID: 'profile.username.invalid',
  USERNAME_UNAVAILABLE: 'profile.username.unavailable',
  USERNAME_RESERVED: 'profile.username.reserved',
  USERNAME_CHANGE_TOO_SOON: 'profile.username.change_too_soon',
  CONFIRMATION_REQUIRED: 'profile.share.confirmation_required',
  PUBLIC_PROFILE_NOT_FOUND: 'profile.public.not_found',
}

export function profileErrorKey(error: unknown, fallback = 'profile.error.save_failed'): string {
  return error instanceof ApiError ? keys[error.code] ?? fallback : fallback
}

export function profileSlotErrorKey(
  error: unknown,
  changed: { background: boolean; frame: boolean },
  fallback = 'profile.error.save_failed',
): string {
  if (error instanceof ApiError && error.code === 'PROFILE_ITEM_UNAVAILABLE') {
    if (changed.background && !changed.frame) return 'profile.background_unavailable'
    if (changed.frame && !changed.background) return 'profile.frame_unavailable'
  }
  return profileErrorKey(error, fallback)
}
