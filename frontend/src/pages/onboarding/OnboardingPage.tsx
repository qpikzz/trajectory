import { stages, stageOf, resumeStep } from '../../onboarding/route'
import { RouteMap } from './RouteMap'
import './route.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../../auth/useAuth'
import { Button, ProgressBar, Skeleton } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { ApiError } from '../../lib/api'
import {
  answerClarification,
  askClarification,
  completeOnboarding,
  getCatalogs,
  getOnboardingState,
  getSummary,
  restartOnboarding,
  saveStep,
  suggestGoals,
} from '../../onboarding/api'
import {
  emptyAnswers,
  type ClarificationField,
  type ClarificationQuestion,
  type GoalOption,
  type OnboardingAnswers,
  type OnboardingCatalogs,
  type OnboardingSummary,
} from '../../onboarding/types'
import {
  LIMITS,
  apiErrorKey,
  answersWithDefaults,
  fieldErrorsFor,
  findIncompleteStep,
  hasErrors,
  stepOverLimit,
  stepPayload,
  validateStep,
  type FieldErrors,
} from '../../onboarding/validation'
import { useRouter } from '../../router/useRouter'
import { AuthPageLayout } from '../auth/AuthPageLayout'
import { OnboardingResult } from './OnboardingResult'
import { ClarificationDialogue, GoalDialogue } from './OnboardingFollowUp'
import { OnboardingWizard } from './OnboardingWizard'

type Mode = 'loading' | 'load_error' | 'form' | 'goals' | 'clarification' | 'review' | 'completed'
const clarificationFields: { field: ClarificationField; answer: keyof OnboardingAnswers }[] = [
  { field: 'goal', answer: 'goal_text' },
  { field: 'custom_interest', answer: 'custom_interest' },
  { field: 'study_comment', answer: 'study_comment' },
  { field: 'extra_info', answer: 'extra_info' },
]

function clampStep(value: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.min(Math.max(Math.trunc(value), 1), LIMITS.totalSteps)
}

function focusFirstInvalid() {
  window.requestAnimationFrame(() => {
    const target = document.querySelector<HTMLElement>(
      '[aria-invalid="true"] input:not([disabled]), '
      + '[aria-invalid="true"] textarea:not([disabled]), '
      + '[aria-invalid="true"] button:not([disabled]), '
      + 'input[aria-invalid="true"], textarea[aria-invalid="true"]',
    )
    target?.focus()
  })
}

export function OnboardingPage() {
  const { t, locale } = useI18n()
  const { navigate } = useRouter()
  const { user, signIn, signOut } = useAuth()
  const [reloadToken, setReloadToken] = useState(0)
  const [mode, setMode] = useState<Mode>('loading')
  const [catalogs, setCatalogs] = useState<OnboardingCatalogs | null>(null)
  const [answers, setAnswers] = useState<OnboardingAnswers>(emptyAnswers)
  const [step, setStep] = useState(1)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [formError, setFormError] = useState<string>()
  const [summary, setSummary] = useState<OnboardingSummary | null>(null)
  const [resultError, setResultError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [canComplete, setCanComplete] = useState(false)
  const [goalOptions, setGoalOptions] = useState<{ locale: string; options: GoalOption[] }>()
  const [question, setQuestion] = useState<{ value: ClarificationQuestion; index: number }>()
  const savingStep = useRef(false)

  const handleAuthError = useCallback((error: unknown): boolean => {
    if (!(error instanceof ApiError) || error.status !== 401) return false
    signOut()
    navigate('/login', { replace: true })
    return true
  }, [navigate, signOut])

  useEffect(() => {
    const controller = new AbortController()

    const load = async () => {
      const [nextCatalogs, state] = await Promise.all([
        getCatalogs(controller.signal),
        getOnboardingState(controller.signal),
      ])
      if (controller.signal.aborted) return

      setCatalogs(nextCatalogs)
      setAnswers(answersWithDefaults(state.answers))
      setCanComplete(state.can_complete)
      setErrors({})
      setSaved(false)

      if (state.status === 'completed') {
        const nextSummary = await getSummary(controller.signal)
        if (controller.signal.aborted) return
        setSummary(nextSummary)
        setMode('completed')
        return
      }

      if (state.current_step > LIMITS.totalSteps) {
        if (state.can_complete) {
          if (state.pending_clarification) {
            const pending = state.pending_clarification
            setQuestion({ value: pending, index: clarificationFields.findIndex((entry) => entry.field === pending.field) })
            setStep(LIMITS.totalSteps)
            setMode('clarification')
            return
          }
          const nextSummary = await getSummary(controller.signal)
          if (controller.signal.aborted) return
          setSummary(nextSummary)
          setStep(LIMITS.totalSteps)
          setMode('review')
        } else {
          setStep(findIncompleteStep(answersWithDefaults(state.answers)))
          setFormError('onboarding.error.onboarding_incomplete')
          setMode('form')
        }
        return
      }

      setStep(resumeStep(state.current_step, answersWithDefaults(state.answers)))
      setMode('form')
    }

    void load().catch((error: unknown) => {
      if (controller.signal.aborted) return
      if (handleAuthError(error)) return
      setResultError(apiErrorKey(error))
      setMode('load_error')
    })

    return () => controller.abort()
  }, [handleAuthError, reloadToken])

  useEffect(() => {
    if (mode !== 'goals' || goalOptions?.locale === locale) return
    let active = true
    void suggestGoals(locale).then((options) => {
      if (active) setGoalOptions({ locale, options })
    }).catch((error: unknown) => {
      if (!active || handleAuthError(error)) return
      setGoalOptions({ locale, options: [] })
      setFormError(apiErrorKey(error))
    })
    return () => { active = false }
  }, [goalOptions?.locale, handleAuthError, locale, mode])

  const updateAnswers = useCallback((patch: Partial<OnboardingAnswers>) => {
    setAnswers((current) => ({ ...current, ...patch }))
    setErrors((current) => {
      const next = { ...current }
      for (const key of Object.keys(patch) as Array<keyof OnboardingAnswers>) {
        delete next[key]
      }
      return next
    })
    setSaved(false)
    setFormError(undefined)
    setResultError(undefined)
  }, [])

  async function showReview() {
    setSummary(await getSummary())
    setStep(LIMITS.totalSteps)
    setMode('review')
  }

  async function askNextQuestion(currentAnswers: OnboardingAnswers, start = 0) {
    for (let index = start; index < clarificationFields.length; index += 1) {
      const { field, answer } = clarificationFields[index]
      const value = currentAnswers[answer]
      if (typeof value !== 'string' || !value.trim()) continue
      try {
        const next = await askClarification(field, value, locale)
        if (next) {
          setQuestion({ value: next, index })
          setMode('clarification')
          return
        }
      } catch (error) {
        if (handleAuthError(error)) return
        break
      }
    }
    setQuestion(undefined)
    await showReview()
  }

  async function submitStep(currentStep: number, currentAnswers: OnboardingAnswers, offerGoals = true) {
    if (savingStep.current || !catalogs) return
    const stage = stageOf(currentStep)
    const fields = offerGoals ? stages[stage] : [4]
    const nextErrors: FieldErrors = {}
    for (const field of fields) Object.assign(nextErrors, validateStep(field, currentAnswers))
    if (hasErrors(nextErrors)) {
      setErrors(nextErrors)
      focusFirstInvalid()
      return
    }

    savingStep.current = true
    setSaving(true)
    setSaved(false)
    setFormError(undefined)
    let field = currentStep
    try {
      let response
      for (field of fields) {
        response = await saveStep(field, stepPayload(field, currentAnswers))
      }
      if (!response) return
      setSaved(true)
      setCanComplete(response.can_complete)

      if (offerGoals && stage === 1 && response.needs_goal_suggestions) {
        try {
          const options = await suggestGoals(locale)
          if (options.length === 3) {
            setGoalOptions({ locale, options })
            setMode('goals')
            return
          }
        } catch (error) {
          if (handleAuthError(error)) return
        }
      }
      if (stage < stages.length - 1) {
        setErrors({})
        setStep(stages[stage + 1][0])
        setMode('form')
        return
      }

      if (!response.can_complete) {
        setStep(findIncompleteStep(currentAnswers))
        setFormError('onboarding.error.onboarding_incomplete')
        return
      }

      await askNextQuestion(currentAnswers)
    } catch (error) {
      if (handleAuthError(error)) return
      const fieldErrors = fieldErrorsFor(error, field)
      if (hasErrors(fieldErrors)) {
        setErrors(fieldErrors)
        focusFirstInvalid()
      } else {
        setFormError(apiErrorKey(error))
      }
    } finally {
      savingStep.current = false
      setSaving(false)
    }
  }

  function chooseGoal(goal: string | null) {
    const updated: OnboardingAnswers = { ...answers, goal_text: goal, goal_source: goal ? 'suggestion' : null }
    updateAnswers(updated)
    setMode('form')
    void submitStep(4, updated, false)
  }

  async function handleQuestion(answer: string | null) {
    if (!question || savingStep.current) return
    savingStep.current = true
    setSaving(true)
    setFormError(undefined)
    try {
      await answerClarification(question.value.id, answer)
      await askNextQuestion(answers, question.index + 1)
    } catch (error) {
      if (!handleAuthError(error)) setFormError(apiErrorKey(error))
    } finally {
      savingStep.current = false
      setSaving(false)
    }
  }

  function handleNext() {
    void submitStep(step, answers)
  }

  function handleBack() {
    setErrors({})
    setFormError(undefined)
    setSaved(false)
    setStep((current) => stages[Math.max(stageOf(current) - 1, 0)][0])
  }

  async function handleEdit(targetStep: number) {
    if (busy) return
    setResultError(undefined)

    if (mode === 'review') {
      setStep(clampStep(targetStep))
      setMode('form')
      return
    }

    setBusy(true)
    try {
      await restartOnboarding()
      const state = await getOnboardingState()
      setAnswers(answersWithDefaults(state.answers))
      setCanComplete(state.can_complete)
      setStep(clampStep(targetStep))
      setErrors({})
      setFormError(undefined)
      setSaved(false)
      setSummary(null)
      setMode('form')
      if (user) {
        signIn({ ...user, onboardingCompleted: false })
      }
    } catch (error) {
      if (handleAuthError(error)) return
      setResultError(apiErrorKey(error))
    } finally {
      setBusy(false)
    }
  }

  async function handleComplete() {
    if (busy) return
    setBusy(true)
    setResultError(undefined)
    try {
      await completeOnboarding()
      if (user) {
        signIn({ ...user, onboardingCompleted: true })
      }
      navigate('/', { replace: true })
    } catch (error) {
      if (handleAuthError(error)) return
      if (error instanceof ApiError && error.code === 'ONBOARDING_ALREADY_COMPLETED') {
        try {
          const nextSummary = await getSummary()
          setSummary(nextSummary)
          if (user) {
            signIn({ ...user, onboardingCompleted: true })
          }
          navigate('/', { replace: true })
          return
        } catch {
          setResultError('onboarding.error.generic')
          return
        }
      }
      setResultError(apiErrorKey(error))
    } finally {
      setBusy(false)
    }
  }

  function renderContent() {
    if (mode === 'loading') {
      return (
        <div className="grid gap-4" aria-busy="true">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-2/3" />
          <p className="type-body-sm text-ink-muted">{t('onboarding.loading')}</p>
        </div>
      )
    }

    if (mode === 'load_error') {
      return (
        <div className="grid gap-4">
          <p role="alert" className="type-body-sm text-error">
            {t(resultError ?? 'onboarding.loadError')}
          </p>
          <Button onClick={() => {
            setMode('loading')
            setResultError(undefined)
            setReloadToken((value) => value + 1)
          }}>
            {t('onboarding.actions.retry')}
          </Button>
        </div>
      )
    }

    if (mode === 'goals') {
      return <>
        <div className="grid gap-2">
          <p className="type-caption text-ink-muted">
            {t('onboarding.progress', { current: 2, total: stages.length })}
          </p>
          <ProgressBar
            value={2}
            max={stages.length}
            label={t('onboarding.title')}
            showValue={false}
          />
        </div>
        <GoalDialogue options={goalOptions?.locale === locale ? goalOptions.options : []}
          busy={saving || goalOptions?.locale !== locale} onChoose={chooseGoal}
          onEdit={() => { updateAnswers({ goal_text: null, goal_source: null }); setMode('form') }}
          onSkip={() => chooseGoal(null)} />
        {formError && <p role="alert" className="type-body-sm text-error">{t(formError)}</p>}
      </>
    }

    if (mode === 'clarification' && question) {
      return <>
        <ClarificationDialogue key={question.value.id} question={question.value} busy={saving}
          onAnswer={(answer) => void handleQuestion(answer)} />
        {formError && <p role="alert" className="type-body-sm text-error">{t(formError)}</p>}
      </>
    }

    if ((mode === 'review' || mode === 'completed') && summary) {
      return (
        <OnboardingResult
          summary={summary}
          completed={mode === 'completed'}
          busy={busy}
          error={resultError}
          onEdit={mode === 'completed' || mode === 'review'
            ? (target) => void handleEdit(target)
            : undefined}
          onComplete={mode === 'review' && canComplete
            ? () => void handleComplete()
            : undefined}
          onContinue={mode === 'completed' ? () => navigate('/') : undefined}
        />
      )
    }

    if (mode === 'form' && catalogs) {
      return (
        <OnboardingWizard
          catalogs={catalogs}
          answers={answers}
          step={step}
          errors={errors}
          saving={saving}
          saved={saved}
          overLimit={stages[stageOf(step)].some(field => stepOverLimit(field, answers))}
          formError={formError}
          onAnswersChange={updateAnswers}
          onBack={handleBack}
          onNext={handleNext}
        />
      )
    }

    return null
  }

  return (
    <AuthPageLayout title={t('onboarding.title')} wide journey={
      <RouteMap stage={mode === 'review' || mode === 'completed' || mode === 'clarification' ? 3 : stageOf(step)}
        answers={answers} catalogs={catalogs} />
    }>
      <div className="public-onboarding-content grid gap-5">
        {mode !== 'form' ? <p className="type-body text-ink-2">{t('onboarding.intro')}</p> : null}
        {renderContent()}
      </div>
    </AuthPageLayout>
  )
}
