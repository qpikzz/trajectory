import { useEffect, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { getUsernameAvailability, registerAccount, type RegistrationResult } from '../../auth/api'
import { useRetryLimit } from '../../auth/useRetryLimit'
import { Button, Checkbox, Icon, Input, PasswordInput } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { ApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import { Link } from '../../router/Link'
import { getLegalDocument, legalDocumentPath, type LegalDocument } from './legalDocuments'
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  passwordRuleState,
  usernameError,
  validateAccount,
  type AccountValues,
  type RegistrationErrors,
} from './registrationValidation'

const passwordRuleKeys = ['length', 'digit', 'upper', 'lower', 'special'] as const

type ConsentField = 'pd_consent' | 'terms_accepted' | 'ai_provider_consent'
const consents = [
  { field: 'pd_consent', document: 'pd_processing', title: 'processing', required: true },
  { field: 'terms_accepted', document: 'terms', title: 'terms', required: true },
  { field: 'ai_provider_consent', document: 'ai_provider_processing', title: 'aiProcessing', required: false },
] as const

const fieldOrder = [
  'email', 'username', 'display_name', 'password', 'password_confirm',
  'pd_consent', 'terms_accepted', 'ai_provider_consent',
] as const

const errorsByCode: Record<string, typeof fieldOrder[number]> = {
  EMAIL_INVALID: 'email',
  EMAIL_UNAVAILABLE: 'email',
  EMAIL_DOMAIN_NOT_ALLOWED: 'email',
  USERNAME_INVALID: 'username',
  USERNAME_RESERVED: 'username',
  USERNAME_UNAVAILABLE: 'username',
  DISPLAY_NAME_INVALID: 'display_name',
  PASSWORD_WEAK: 'password',
  PASSWORD_MISMATCH: 'password_confirm',
  CONSENT_REQUIRED: 'pd_consent',
  TERMS_REQUIRED: 'terms_accepted',
}

interface RegistrationDetailsProps {
  values: AccountValues
  ageToken: string
  testRegistration: boolean
  setValues: Dispatch<SetStateAction<AccountValues>>
  onBack: () => void
  onExpired: () => void
  onSuccess: (result: RegistrationResult) => void
}

export function RegistrationDetails({
  values, ageToken, testRegistration, setValues, onBack, onExpired, onSuccess,
}: RegistrationDetailsProps) {
  const { t, locale } = useI18n()
  const [revision, setRevision] = useState(0)
  const [documents, setDocuments] = useState<{ key: string; items: (LegalDocument | null)[] }>()
  const [lookup, setLookup] = useState<{ username: string; status: 'free' | 'taken' | 'unavailable' }>()
  const [errors, setErrors] = useState<RegistrationErrors>({})
  const [error, setError] = useState<string>()
  const [loading, setLoading] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const submitting = useRef(false)
  const { remaining, start } = useRetryLimit()
  const documentsKey = locale + ':' + revision
  const loaded = documents?.key === documentsKey ? documents.items : undefined
  const [pdDocument, termsDocument, aiDocument, policy] = loaded ?? []
  const canRegister = testRegistration || (!!pdDocument && !!termsDocument && !!policy)
  const username = values.username.trim().toLowerCase()
  const validUsername = !usernameError(values.username)
  const usernameState = validUsername ? (lookup?.username === username ? lookup.status : 'checking') : undefined
  const passwordRules = passwordRuleState(values.password)

  useEffect(() => {
    if (testRegistration) return
    const request = new AbortController()
    void Promise.all([
      ...consents.map(({ document }) => getLegalDocument(document, locale, request.signal).catch(() => null)),
      getLegalDocument('privacy_policy', locale, request.signal).catch(() => null),
    ]).then((items) => {
      if (!request.signal.aborted) setDocuments({ key: documentsKey, items })
    })
    return () => request.abort()
  }, [documentsKey, locale, testRegistration])

  useEffect(() => {
    if (!validUsername) return
    const request = new AbortController()
    const timer = window.setTimeout(() => {
      void getUsernameAvailability(username, request.signal).then(
        (available) => {
          if (!request.signal.aborted) setLookup({ username, status: available ? 'free' : 'taken' })
        },
        () => {
          if (!request.signal.aborted) setLookup({ username, status: 'unavailable' })
        },
      )
    }, 400)
    return () => {
      window.clearTimeout(timer)
      request.abort()
    }
  }, [username, validUsername])

  function update<K extends keyof AccountValues>(field: K, value: AccountValues[K]) {
    setValues((current) => ({ ...current, [field]: value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
    setError(undefined)
  }

  function focusFirst(next: RegistrationErrors) {
    const first = fieldOrder.find((field) => next[field])
    if (first) {
      window.requestAnimationFrame(() => {
        const control = formRef.current?.elements.namedItem(first)
        if (control instanceof HTMLElement) control.focus()
      })
    }
  }

  function fieldError(field: keyof AccountValues) {
    const key = errors[field]
    return key ? t(key) : undefined
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current || remaining > 0 || !canRegister) return
    const next = validateAccount(values, !testRegistration)
    if (usernameState === 'taken') next.username = 'auth.error.username_unavailable'
    setErrors(next)
    setError(undefined)
    if (Object.keys(next).length > 0) {
      focusFirst(next)
      return
    }

    submitting.current = true
    setLoading(true)
    try {
      const result = await registerAccount({
        ...values,
        age_token: ageToken,
        email: values.email.normalize('NFKC').trim(),
        username,
        display_name: values.display_name.normalize('NFKC').trim(),
        ...(testRegistration ? { test_registration: true } : {}),
        pd_consent: !testRegistration && values.pd_consent,
        terms_accepted: !testRegistration && values.terms_accepted,
        pd_document_version: testRegistration ? null : pdDocument?.version ?? null,
        terms_document_version: testRegistration ? null : termsDocument?.version ?? null,
        ai_provider_consent: !testRegistration && values.ai_provider_consent && !!aiDocument,
        ai_provider_document_version: !testRegistration && values.ai_provider_consent ? aiDocument?.version ?? null : null,
      })
      onSuccess(result)
    } catch (failure) {
      if (!(failure instanceof ApiError)) {
        setError('auth.error.network')
      } else if (failure.code === 'AGE_RESTRICTED') {
        onExpired()
      } else if (failure.code === 'CONSENT_VERSION_OUTDATED') {
        setError('auth.error.consent_version_outdated')
        setValues((current) => ({ ...current, pd_consent: false, terms_accepted: false, ai_provider_consent: false }))
        setRevision((value) => value + 1)
      } else if (failure.status === 429) {
        setError('auth.error.rate_limited')
        start(failure.retryAfter ?? 60)
      } else {
        const field = errorsByCode[failure.code]
        const mapped: RegistrationErrors = field ? { [field]: 'auth.error.' + failure.code.toLowerCase() } : {}
        for (const name of fieldOrder) {
          if (failure.fields?.[name] && !mapped[name]) mapped[name] = 'auth.error.invalid_field'
        }
        if (Object.keys(mapped).length > 0) {
          setErrors(mapped)
          focusFirst(mapped)
        } else {
          setError('auth.error.unavailable')
        }
      }
    } finally {
      submitting.current = false
      setLoading(false)
    }
  }

  return (
    <form ref={formRef} noValidate onSubmit={(event) => void submit(event)} className="grid gap-4">
      <fieldset disabled={loading || remaining > 0} className="grid gap-4">
        <Input
          label={t('auth.register.field.email')} name="email" type="email" autoComplete="email" maxLength={254}
          required value={values.email} error={fieldError('email')} onChange={(event) => update('email', event.target.value)}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label={t('auth.register.field.username')} name="username" autoComplete="username" autoCapitalize="none"
            required maxLength={20} value={values.username}
            error={fieldError('username')}
            hint={usernameState ? t('auth.register.username.' + usernameState) : t('auth.register.username.hint')}
            onChange={(event) => {
              const value = event.target.value
              if (value.trim().toLowerCase() !== username) setLookup(undefined)
              update('username', value)
            }}
          />
          <span role="status" className="sr-only">
            {usernameState ? t('auth.register.username.' + usernameState) : ''}
          </span>
          <Input
            label={t('auth.register.field.display_name')} name="display_name" autoComplete="nickname" maxLength={80}
            required value={values.display_name} error={fieldError('display_name')}
            onChange={(event) => update('display_name', event.target.value)}
          />
        </div>
        <PasswordInput
          label={t('auth.register.field.password')} name="password" autoComplete="new-password" maxLength={PASSWORD_MAX_LENGTH}
          required value={values.password} error={fieldError('password')}
          hint={t('auth.register.passwordHint')} onChange={(event) => update('password', event.target.value)}
        />
        {values.password ? <ul className="grid gap-1.5 sm:grid-cols-2">
          {passwordRuleKeys.map((rule) => {
            const met = passwordRules[rule]
            return (
              <li
                key={rule}
                className={cn(
                  'flex items-center gap-2 type-caption',
                  met ? 'text-success' : 'text-ink-muted',
                )}
              >
                <Icon name={met ? 'check' : 'close'} size={16} />
                <span>{t('auth.register.passwordRules.' + rule, {
                  min: PASSWORD_MIN_LENGTH,
                  max: PASSWORD_MAX_LENGTH,
                })}</span>
              </li>
            )
          })}
        </ul> : null}
        <PasswordInput
          label={t('auth.register.field.password_confirm')} name="password_confirm" autoComplete="new-password"
          required maxLength={PASSWORD_MAX_LENGTH} value={values.password_confirm} error={fieldError('password_confirm')}
          onChange={(event) => update('password_confirm', event.target.value)}
        />
        <div aria-hidden="true" className="sr-only">
          <input
            name="honeypot" tabIndex={-1} autoComplete="off" value={values.honeypot}
            onChange={(event) => update('honeypot', event.target.value)}
          />
        </div>

        {testRegistration ? (
          <p role="status" className="type-body-sm text-ink-2">{t('auth.register.testMode')}</p>
        ) : <div className="mt-2 grid gap-2 border-t border-border-subtle pt-4">
          {policy ? <Link
            to={legalDocumentPath('privacy_policy', policy.version)}
            target="_blank" rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center rounded-sm type-body-sm text-teal-500 underline focus-ring"
          >
            {t('auth.legal.privacy') + ' · ' + t('auth.legal.version', { version: policy.version })}
          </Link> : null}
          {!canRegister ? (
            <p role="status" className="type-body-sm text-ink-2">
              {t(loaded ? 'auth.register.documentsUnavailable' : 'common.states.loading')}
            </p>
          ) : null}
          {consents.map(({ document, field, title, required }, index) => {
            const published = loaded?.[index]
            const message = fieldError(field)
            const consentField: ConsentField = field
            return (
              <div key={field}>
                <Checkbox
                  name={field}
                  label={t('auth.register.field.' + field) + (required ? ' *' : '')}
                  required={required}
                  disabled={!published || !policy}
                  checked={!!published && values[field]}
                  aria-invalid={message ? true : undefined}
                  aria-describedby={message ? 'registration-error-' + field : undefined}
                  onChange={(event) => update(consentField, event.target.checked)}
                />
                <Link
                  to={legalDocumentPath(document, published?.version)}
                  target="_blank" rel="noopener noreferrer"
                  className="ml-9 inline-flex min-h-11 items-center rounded-sm type-body-sm text-teal-500 underline focus-ring"
                >
                  {t('auth.legal.' + title)}
                  {published ? ' · ' + t('auth.legal.version', { version: published.version }) : null}
                </Link>
                {loaded && !published ? (
                  <p className="ml-9 type-caption text-ink-2">{t('auth.legal.unavailable')}</p>
                ) : null}
                {message ? (
                  <p id={'registration-error-' + field} role="alert" className="type-caption text-error">{message}</p>
                ) : null}
              </div>
            )
          })}
        </div>}
      </fieldset>
      {error ? <p role="alert" className="type-body-sm text-error">{t(error)}</p> : null}
      {remaining > 0 ? (
        <p role="timer" className="type-caption text-ink-muted">{t('auth.retryAfter', { seconds: remaining })}</p>
      ) : null}
      <div className="mt-2 grid gap-2 sm:flex">
        <Button variant="secondary" disabled={loading} onClick={onBack}>{t('auth.register.back')}</Button>
        <Button type="submit" size="lg" className="grow" loading={loading} disabled={!canRegister || remaining > 0}>
          {t('auth.register.submit')}
        </Button>
      </div>
    </form>
  )
}
