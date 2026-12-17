import { hasErrors, validateStep } from './validation'
import type { OnboardingAnswers } from './types'

// Keep the API's answer numbers independent of the three visible screens.
export const stages = [[1, 6], [2, 3, 4], [5, 7, 8]]
export const stageOf = (step: number) => stages.findIndex(fields => fields.includes(step))

export function resumeStep(step: number, answers: OnboardingAnswers) {
  // The server stores the highest saved step + 1, even after saving 6 before 2.
  for (const fields of stages) {
    if (fields.some(field => hasErrors(validateStep(field, answers)))) return fields[0]
    if (fields.includes(4) && (step === 4 || (step === 7 && !answers.goal_status))) return 2
  }
  return 5
}
