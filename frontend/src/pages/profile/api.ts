import { clearCsrfToken, prepareAuth } from '../../auth/api'
import { ApiError, apiRequest, readJson } from '../../lib/api'

export const avatarIds = ['avatar_1', 'avatar_2', 'avatar_3', 'avatar_4'] as const
export type AvatarId = (typeof avatarIds)[number]

export interface Profile {
  username: string
  display_name: string
  avatar_id: AvatarId
  privacy_mode: 'private'
  plan: 'free' | 'plus' | 'pro'
  plan_badge: 'plus' | 'pro' | null
}

type ProfileChanges = Partial<Pick<Profile, 'display_name' | 'avatar_id'>>

async function readProfile(response: Response): Promise<Profile> {
  const profile = await readJson<Profile>(response)
  if (!profile || typeof profile.username !== 'string' || typeof profile.display_name !== 'string'
    || !avatarIds.includes(profile.avatar_id) || profile.privacy_mode !== 'private'
    || !['free', 'plus', 'pro'].includes(profile.plan)
    || profile.plan_badge !== (profile.plan === 'free' ? null : profile.plan)) {
    throw new ApiError(response.status, 'INVALID_RESPONSE')
  }
  return profile
}

export async function getProfile(signal: AbortSignal): Promise<Profile> {
  return readProfile(await apiRequest('/profile/me', { signal }))
}

export async function saveProfile(changes: ProfileChanges, signal: AbortSignal): Promise<Profile> {
  const send = async () => apiRequest('/profile/me', {
    method: 'PATCH',
    signal,
    headers: {
      'X-CSRF-Token': await prepareAuth(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(changes),
  })

  try {
    return await readProfile(await send())
  } catch (error) {
    if (signal.aborted || !(error instanceof ApiError) || error.code !== 'CSRF_INVALID') throw error
    clearCsrfToken()
    return readProfile(await send())
  }
}
