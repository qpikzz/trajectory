export interface InterestArea {
  id: string
  slug: string
  name_key: string
  group: string
  sort_order: number
}

export interface WhoType {
  id: string
  name_key: string
}

export interface StudyTime {
  id: string
  label_key: string
  min_minutes: number
  max_minutes: number | null
  target_minutes: number
}

export interface StudyStatus {
  id: string
  label_key: string
}

export interface Tone {
  id: string
  label_key: string
}

export interface OnboardingCatalogs {
  interest_areas: InterestArea[]
  who_types: WhoType[]
  study_times: StudyTime[]
  study_statuses: StudyStatus[]
  tones: Tone[]
}

export interface OnboardingAnswers {
  who_type: string | null
  who_other: string | null
  interest_area_ids: string[]
  custom_interest: string | null
  primary_interest_area_id: string | null
  goal_text: string | null
  goal_status: 'defined' | 'undefined' | null
  goal_source: 'user' | 'suggestion' | null
  study_time: string | null
  study_status: string | null
  study_comment: string | null
  tone: string | null
  extra_info: string | null
}

export type OnboardingStatus = 'not_started' | 'in_progress' | 'completed'

export interface OnboardingState {
  status: OnboardingStatus
  attempt: number
  current_step: number
  answers: OnboardingAnswers
  clarification_count: number
  can_complete: boolean
  completed_at: string | null
  last_restart_at: string | null
  pending_clarification?: (ClarificationQuestion & { field: string }) | null
}

export interface SaveStepResponse {
  status: 'saved'
  current_step: number
  can_complete: boolean
  needs_goal_suggestions: boolean
}

export type ClarificationField = 'goal' | 'custom_interest' | 'study_comment' | 'extra_info'

export interface GoalOption {
  id: string
  text: string
}

export interface ClarificationQuestion {
  id: string
  text: string
}

export interface CompleteResponse {
  status: 'completed'
  onboarding_completed_at: string
}

export interface RestartResponse {
  status: 'in_progress'
  attempt: number
  last_restart_at: string
}

export interface SummaryInterest {
  interest_area_id: string
  slug: string
  name_key: string | null
  is_primary: boolean
  custom_text?: string | null
}

export interface OnboardingSummary {
  goal: {
    status: 'defined' | 'undefined'
    text: string | null
    source: string | null
  }
  interests: SummaryInterest[]
  primary_interest_area_id: string | null
  study_time: string | null
  study_status: string | null
  tone: string | null
  completed_at: string | null
}

export const emptyAnswers: OnboardingAnswers = {
  who_type: null,
  who_other: null,
  interest_area_ids: [],
  custom_interest: null,
  primary_interest_area_id: null,
  goal_text: null,
  goal_status: null,
  goal_source: null,
  study_time: null,
  study_status: null,
  study_comment: null,
  tone: null,
  extra_info: null,
}

export type AnswerField = keyof OnboardingAnswers
