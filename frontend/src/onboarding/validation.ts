import { ApiError } from '../lib/api'
import { emptyAnswers, type OnboardingAnswers } from './types'

export const LIMITS = {
  interestMax: 5,
  customInterest: 40,
  whoOther: 60,
  goal: 500,
  studyComment: 300,
  extraInfo: 1000,
  totalSteps: 8,
} as const

export type FieldErrors = Partial<Record<keyof OnboardingAnswers, string>>

function cleanLength(value: string | null | undefined): number {
  return (value ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().length
}

export function normalizeText(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, ' ').trim()
}

export function validateStep(
  step: number,
  answers: OnboardingAnswers,
): FieldErrors {
  const errors: FieldErrors = {}
  if (step === 1) {
    if (!answers.who_type) {
      errors.who_type = 'onboarding.error.who_required'
    } else if (
      answers.who_type === 'other'
      && cleanLength(answers.who_other) === 0
    ) {
      errors.who_other = 'onboarding.error.who_required'
    } else if (cleanLength(answers.who_other) > LIMITS.whoOther) {
      errors.who_other = 'onboarding.error.who_other_too_long'
    }
  } else if (step === 2) {
    const total = answers.interest_area_ids.length
      + (cleanLength(answers.custom_interest) > 0 ? 1 : 0)
    if (total === 0) {
      errors.interest_area_ids = 'onboarding.error.interest_required'
    } else if (total > LIMITS.interestMax) {
      errors.interest_area_ids = 'onboarding.error.interest_limit_exceeded'
    }
    if (cleanLength(answers.custom_interest) > LIMITS.customInterest) {
      errors.custom_interest = 'onboarding.error.custom_interest_too_long'
    }
  } else if (step === 3) {
    const selected = answers.interest_area_ids
    if (selected.length > 1
      && (!answers.primary_interest_area_id
        || !selected.includes(answers.primary_interest_area_id))) {
      errors.primary_interest_area_id = 'onboarding.error.primary_interest_invalid'
    }
  } else if (step === 4) {
    if (cleanLength(answers.goal_text) > LIMITS.goal) {
      errors.goal_text = 'onboarding.error.goal_too_long'
    }
  } else if (step === 5) {
    if (!answers.study_time) {
      errors.study_time = 'onboarding.error.study_time_required'
    }
  } else if (step === 6) {
    if (!answers.study_status) {
      errors.study_status = 'onboarding.error.study_status_required'
    }
    if (cleanLength(answers.study_comment) > LIMITS.studyComment) {
      errors.study_comment = 'onboarding.error.study_comment_too_long'
    }
  } else if (step === 7) {
    if (!answers.tone) {
      errors.tone = 'onboarding.error.tone_required'
    }
  } else if (step === 8) {
    if (cleanLength(answers.extra_info) > LIMITS.extraInfo) {
      errors.extra_info = 'onboarding.error.extra_info_too_long'
    }
  }
  return errors
}

export function hasErrors(errors: FieldErrors): boolean {
  return Object.keys(errors).length > 0
}

export function stepOverLimit(step: number, answers: OnboardingAnswers): boolean {
  if (step === 1) return cleanLength(answers.who_other) > LIMITS.whoOther
  if (step === 2) {
    return cleanLength(answers.custom_interest) > LIMITS.customInterest
      || answers.interest_area_ids.length
        + (cleanLength(answers.custom_interest) > 0 ? 1 : 0) > LIMITS.interestMax
  }
  if (step === 4) return cleanLength(answers.goal_text) > LIMITS.goal
  if (step === 6) return cleanLength(answers.study_comment) > LIMITS.studyComment
  if (step === 8) return cleanLength(answers.extra_info) > LIMITS.extraInfo
  return false
}

export function stepPayload(step: number, answers: OnboardingAnswers): object {
  if (step === 1) {
    const whoOther = normalizeText(answers.who_other ?? '')
    return {
      who_type: answers.who_type,
      who_other: answers.who_type === 'other' && whoOther ? whoOther : null,
    }
  }
  if (step === 2) {
    const custom = normalizeText(answers.custom_interest ?? '')
    return {
      interest_area_ids: answers.interest_area_ids,
      custom_interest: custom || null,
    }
  }
  if (step === 3) {
    return { primary_interest_area_id: answers.primary_interest_area_id }
  }
  if (step === 4) {
    const goal = normalizeText(answers.goal_text ?? '')
    return {
      goal_text: goal || null,
      goal_source: goal ? (answers.goal_source ?? 'user') : null,
    }
  }
  if (step === 5) return { study_time: answers.study_time }
  if (step === 6) {
    const comment = normalizeText(answers.study_comment ?? '')
    return {
      study_status: answers.study_status,
      study_comment: comment || null,
    }
  }
  if (step === 7) return { tone: answers.tone }
  const extra = normalizeText(answers.extra_info ?? '')
  return { extra_info: extra || null }
}

export function findIncompleteStep(answers: OnboardingAnswers): number {
  const required: Array<[number, string | null]> = [
    [1, answers.who_type],
    [2, answers.interest_area_ids.length || cleanLength(answers.custom_interest) ? 'ok' : null],
    [5, answers.study_time],
    [6, answers.study_status],
    [7, answers.tone],
  ]
  for (const [step, value] of required) {
    if (!value) return step
  }
  if (answers.interest_area_ids.length > 1
    && (!answers.primary_interest_area_id
      || !answers.interest_area_ids.includes(answers.primary_interest_area_id))) {
    return 3
  }
  return 8
}

const knownErrors = new Set([
  'VALIDATION_ERROR', 'WHO_REQUIRED', 'WHO_OTHER_TOO_LONG',
  'INTEREST_REQUIRED', 'INTEREST_LIMIT_EXCEEDED', 'INTEREST_INVALID',
  'CUSTOM_INTEREST_TOO_LONG', 'PRIMARY_INTEREST_INVALID', 'GOAL_TOO_LONG',
  'STUDY_TIME_REQUIRED', 'STUDY_STATUS_REQUIRED', 'STUDY_COMMENT_TOO_LONG',
  'TONE_REQUIRED', 'EXTRA_INFO_TOO_LONG', 'TEXT_REJECTED',
  'ONBOARDING_INCOMPLETE', 'ONBOARDING_RESTART_TOO_SOON',
  'ONBOARDING_ALREADY_COMPLETED', 'RATE_LIMITED', 'CSRF_INVALID',
  'UNAUTHENTICATED', 'INTERNAL_ERROR',
])

export function apiErrorKey(error: unknown): string {
  if (!(error instanceof ApiError)) return 'onboarding.error.network'
  if (error.code === 'INVALID_RESPONSE' || error.code === 'REQUEST_FAILED') {
    return 'onboarding.error.generic'
  }
  const normalized = error.code.toUpperCase()
  if (!knownErrors.has(normalized)) return 'onboarding.error.generic'
  return 'onboarding.error.' + normalized.toLowerCase()
}

const codeToField: Record<string, keyof OnboardingAnswers> = {
  WHO_REQUIRED: 'who_type',
  WHO_OTHER_TOO_LONG: 'who_other',
  INTEREST_REQUIRED: 'interest_area_ids',
  INTEREST_LIMIT_EXCEEDED: 'interest_area_ids',
  INTEREST_INVALID: 'interest_area_ids',
  CUSTOM_INTEREST_TOO_LONG: 'custom_interest',
  PRIMARY_INTEREST_INVALID: 'primary_interest_area_id',
  GOAL_TOO_LONG: 'goal_text',
  STUDY_TIME_REQUIRED: 'study_time',
  STUDY_STATUS_REQUIRED: 'study_status',
  STUDY_COMMENT_TOO_LONG: 'study_comment',
  TONE_REQUIRED: 'tone',
  EXTRA_INFO_TOO_LONG: 'extra_info',
}

export function fieldErrorsFor(error: unknown, step: number): FieldErrors {
  if (!(error instanceof ApiError)) return {}
  if (error.code === 'TEXT_REJECTED') {
    if (step === 2) return { custom_interest: apiErrorKey(error) }
    if (step === 4) return { goal_text: apiErrorKey(error) }
    if (step === 6) return { study_comment: apiErrorKey(error) }
    return { extra_info: apiErrorKey(error) }
  }
  const field = codeToField[error.code]
  return field ? { [field]: apiErrorKey(error) } : {}
}

export function answersWithDefaults(
  answers: Partial<OnboardingAnswers> | null | undefined,
): OnboardingAnswers {
  return { ...emptyAnswers, ...(answers ?? {}) }
}
