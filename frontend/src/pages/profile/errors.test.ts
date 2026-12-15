import { describe, expect, it } from 'vitest'
import { ApiError } from '../../lib/api'
import { profileErrorKey, profileSlotErrorKey } from './errors'

describe('profile errors', () => {
  it('maps API codes to profile i18n keys', () => {
    expect(profileErrorKey(new ApiError(422, 'DISPLAY_NAME_INVALID'))).toBe('profile.display_name_invalid')
    expect(profileErrorKey(new ApiError(422, 'AVATAR_INVALID'))).toBe('profile.avatar_invalid')
    expect(profileErrorKey(new ApiError(422, 'THEME_INVALID'))).toBe('profile.theme_invalid')
    expect(profileErrorKey(new ApiError(403, 'THEME_PREMIUM_REQUIRED'))).toBe('profile.theme_premium_required')
    expect(profileErrorKey(new ApiError(422, 'ACHIEVEMENT_NOT_EARNED'))).toBe('profile.achievement_not_earned')
    expect(profileErrorKey(new ApiError(422, 'SHOWCASE_LIMIT_EXCEEDED'))).toBe('profile.showcase.limit_exceeded')
  })

  it('maps an unavailable cosmetic to the changed slot', () => {
    const error = new ApiError(403, 'PROFILE_ITEM_UNAVAILABLE')
    expect(profileSlotErrorKey(error, { background: true, frame: false })).toBe('profile.background_unavailable')
    expect(profileSlotErrorKey(error, { background: false, frame: true })).toBe('profile.frame_unavailable')
  })

  it('falls back for unknown or ambiguous failures', () => {
    expect(profileErrorKey(new ApiError(500, 'UNEXPECTED'))).toBe('profile.error.save_failed')
    expect(profileErrorKey(new Error('network'))).toBe('profile.error.save_failed')
    expect(profileSlotErrorKey(
      new ApiError(403, 'PROFILE_ITEM_UNAVAILABLE'),
      { background: true, frame: true },
    )).toBe('profile.error.item_unavailable')
  })
})
