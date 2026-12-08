import { useEffect, useRef, useState, type FormEvent } from 'react'
import { checkAge, prepareAuth, type RegistrationResult } from '../../auth/api'
import { useAuth } from '../../auth/useAuth'
import { useRetryLimit } from '../../auth/useRetryLimit'
import { Button, Input } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { ApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import { Link } from '../../router/Link'
import { useRouter } from '../../router/useRouter'
import { AuthPageLayout } from './AuthPageLayout'
import { RegistrationDetails } from './RegistrationDetails'
import {
  initialAccountValues,
  isEligibleBirthDate,
  isValidBirthDate,
  todayInMoscow,
} from './registrationValidation'

const steps = ['age', 'account'] as const
type Step = typeof steps[number]

export function RegisterPage() {
  const { t, locale } = useI18n()
  const { signIn } = useAuth()
  const { navigate } = useRouter()
  const [step, setStep] = useState<Step>('age')
  const [date, setDate] = useState('')
  const [ageToken, setAgeToken] = useState('')
  const [testRegistration, setTestRegistration] = useState(false)
  const [pending, setPending] = useState(false)
  const [values, setValues] = useState(initialAccountValues)
  const [ageError, setAgeError] = useState<string>()
  const [loading, setLoading] = useState(false)
  const submitting = useRef(false)
  const dateRef = useRef<HTMLInputElement>(null)
  const stepHeading = useRef<HTMLHeadingElement>(null)
  const previousStep = useRef<Step>('age')
  const previousLocale = useRef(locale)
  const { remaining, start } = useRetryLimit()

  useEffect(() => {
    void prepareAuth().catch(() => undefined)
  }, [])

  useEffect(() => {
    if (previousStep.current !== step) stepHeading.current?.focus()
    previousStep.current = step
  }, [step])

  useEffect(() => {
    if (previousLocale.current !== locale) {
      setValues((current) => ({ ...current, pd_consent: false, terms_accepted: false, ai_provider_consent: false }))
    }
    previousLocale.current = locale
  }, [locale])

  async function submitAge(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current || remaining > 0) return
    setAgeError(undefined)
    if (!isValidBirthDate(date)) {
      setAgeError('auth.error.invalid_date')
      dateRef.current?.focus()
      return
    }
    if (!isEligibleBirthDate(date)) {
      setAgeError('auth.error.age_restricted')
      setDate('')
      setValues(initialAccountValues)
      dateRef.current?.focus()
      return
    }
    submitting.current = true
    setLoading(true)
    try {
      const age = await checkAge(date)
      setAgeToken(age.token)
      setTestRegistration(age.testRegistration)
      setStep('account')
    } catch (failure) {
      if (!(failure instanceof ApiError)) {
        setAgeError('auth.error.network')
      } else if (failure.code === 'AGE_RESTRICTED') {
        setAgeError('auth.error.age_restricted')
        setDate('')
        setValues(initialAccountValues)
      } else if (failure.status === 429) {
        const blocked = failure.code === 'AGE_ATTEMPTS_BLOCKED'
        setAgeError(blocked ? 'auth.error.age_attempts_blocked' : 'auth.error.rate_limited')
        if (blocked) {
          setDate('')
          setValues(initialAccountValues)
        }
        start(failure.retryAfter ?? (blocked ? 86400 : 60))
      } else {
        setAgeError(failure.status === 422 ? 'auth.error.invalid_date' : 'auth.error.unavailable')
      }
    } finally {
      submitting.current = false
      setLoading(false)
    }
  }

  function goToAge(expired = false) {
    setAgeToken('')
    setPending(false)
    setAgeError(expired ? 'auth.error.age_expired' : undefined)
    setStep('age')
  }

  function finish(result: RegistrationResult) {
    if (result.status === 'registered') {
      signIn(result.user)
      navigate(result.user.onboardingCompleted ? '/' : '/onboarding', { replace: true })
      return
    }
    setPending(true)
    setValues(initialAccountValues)
    setAgeToken('')
    setDate('')
  }

  return (
    <AuthPageLayout title={t('auth.register.title')}>
      <ol aria-label={t('auth.register.steps')} className="mb-6 grid grid-cols-2 gap-2">
        {steps.map((item, index) => {
          const currentIndex = steps.indexOf(step)
          const current = step === item
          const completed = index < currentIndex
          const canGoBack = completed && !pending
          return (
            <li key={item}>
              <button
                type="button"
                disabled={!canGoBack}
                onClick={() => {
                  if (item === 'age') goToAge()
                }}
                title={canGoBack ? t('auth.register.back') : undefined}
                aria-current={current ? 'step' : undefined}
                className={cn(
                  'motion-standard focus-ring flex h-full w-full flex-col justify-center rounded-sm border px-2.5 py-2 text-left',
                  current
                    ? 'border-teal-500 bg-teal-100'
                    : completed
                      ? 'border-teal-500 bg-transparent'
                      : 'border-border-subtle bg-transparent',
                  canGoBack ? 'hover:bg-teal-100' : 'disabled:cursor-default',
                )}
              >
                <span className="flex items-center gap-2">
                  <span
                    className={cn(
                      'flex size-6 shrink-0 items-center justify-center rounded-pill type-caption',
                      current || completed
                        ? 'bg-teal-500 text-ink-on-teal'
                        : 'bg-bg-raised text-ink-muted',
                    )}
                  >
                    {index + 1}
                  </span>
                  <span
                    className={cn(
                      'type-caption wrap-break-word',
                      current
                        ? 'font-semibold text-teal-500'
                        : completed
                          ? 'text-teal-500'
                          : 'text-ink-muted',
                    )}
                  >
                    {t('auth.register.step.' + item)}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      <h2 tabIndex={-1} ref={stepHeading} className="mb-4 type-h4">
        {t(pending ? 'auth.register.heading.pending' : 'auth.register.heading.' + step)}
      </h2>

      {step === 'age' ? (
        <form noValidate onSubmit={(event) => void submitAge(event)}>
          <fieldset disabled={loading || remaining > 0} className="grid gap-5">
            <Input
              ref={dateRef}
              type="date"
              name="birth_date"
              label={t('auth.register.field.birth_date')}
              autoComplete="off"
              max={todayInMoscow()}
              value={date}
              required
              error={ageError === 'auth.error.invalid_date' ? t(ageError) : undefined}
              onChange={(event) => {
                setDate(event.target.value)
                setAgeError(undefined)
              }}
            />
            <Button type="submit" size="lg" loading={loading} disabled={loading || remaining > 0}>
              {t('auth.register.continue')}
            </Button>
          </fieldset>
          {ageError && ageError !== 'auth.error.invalid_date' ? (
            <p role="alert" className="mt-4 type-body-sm text-ink-2">{t(ageError)}</p>
          ) : null}
          {remaining > 0 ? (
            <p role="timer" className="mt-2 type-caption text-ink-muted">
              {t('auth.retryAfter', { seconds: remaining })}
            </p>
          ) : null}
        </form>
      ) : null}

      {step === 'account' ? (
        pending ? (
          <p role="status" className="type-body text-ink-2">
            {t('auth.register.pendingMessage')}
          </p>
        ) : (
          <RegistrationDetails
            ageToken={ageToken}
            testRegistration={testRegistration}
            values={values}
            setValues={setValues}
            onBack={() => goToAge()}
            onExpired={() => goToAge(true)}
            onSuccess={finish}
          />
        )
      ) : null}

      <p className="mt-5 type-body-sm text-ink-2">
        {t('auth.register.haveAccount')}{' '}
        <Link
          to="/login"
          className="inline-flex min-h-11 items-center rounded-sm font-semibold text-teal-500 hover:underline focus-ring"
        >
          {t('auth.register.signIn')}
        </Link>
      </p>
    </AuthPageLayout>
  )
}
