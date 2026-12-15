import { clearCsrfToken, prepareAuth } from '../../auth/api'
import { ApiError, apiRequest, readJson } from '../../lib/api'

export type GuideStepId =
  | 'mentor_chat' | 'first_message' | 'plan' | 'schedule' | 'storage' | 'notes'
  | 'progress' | 'settings' | 'create_note' | 'open_profile' | 'open_settings' | 'shop_purchase'

export interface GuideStep {
  step_id: GuideStepId
  kind: 'tour' | 'action'
  status: 'pending' | 'confirmed'
}

export interface GuideState {
  guide_version: string
  phase: 'tour' | 'actions'
  status: 'not_started' | 'in_progress' | 'completed' | 'skipped'
  dismissed: boolean
  steps: GuideStep[]
}

export const guideEvidenceChanged = 'trajectory:guide-evidence-changed'

export function notifyGuideEvidence() {
  window.dispatchEvent(new Event(guideEvidenceChanged))
}

export function getGuide(signal?: AbortSignal) {
  return apiRequest('/guide/me', { signal }).then(async (response) => {
    const state = await readJson<GuideState>(response)
    if (typeof state?.guide_version !== 'string' || !Array.isArray(state.steps)) {
      throw new ApiError(response.status, 'INVALID_RESPONSE')
    }
    return state
  })
}

export async function writeGuide<T = GuideState>(action: 'start' | 'skip' | 'restart' | 'dismiss' | 'route-open', payload: object = {}, signal?: AbortSignal) {
  const send = async () => apiRequest('/guide/' + action, {
    method: 'POST',
    signal,
    referrerPolicy: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': await prepareAuth(),
      'Accept-Language': document.documentElement.lang,
    },
    body: JSON.stringify(payload),
  })
  let response: Response
  try {
    response = await send()
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'CSRF_INVALID') throw error
    clearCsrfToken()
    response = await send()
  }
  return readJson<T>(response)
}
