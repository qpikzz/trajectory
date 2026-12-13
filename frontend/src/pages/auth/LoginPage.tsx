import { useEffect, useRef, useState, type FormEvent } from 'react'
import { loginWithPassword, prepareAuth } from '../../auth/api'
import { rememberChallenge } from '../../auth/pending-challenge'
import { useAuth } from '../../auth/useAuth'
import { useRetryLimit } from '../../auth/useRetryLimit'
import { Button, Input, PasswordInput } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { ApiError } from '../../lib/api'
import { Link } from '../../router/Link'
import { useRouter } from '../../router/useRouter'
import { AuthPageLayout } from './AuthPageLayout'

export function LoginPage() {
  const { t } = useI18n()
  const { signIn } = useAuth()
  const { location, navigate } = useRouter()
  const verified = new URLSearchParams(location.search).get('verified') === '1'
  const [loading, setLoading] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<{ identifier?: string; password?: string }>({})
  const [error, setError] = useState<string>()
  const identifierRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const submitting = useRef(false)
  const { remaining, start } = useRetryLimit()
  const disabled = loading || remaining > 0

  useEffect(() => {
    void prepareAuth().catch(() => undefined)
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current || remaining > 0) return
    const identifier = identifierRef.current?.value.trim() ?? ''
    const password = passwordRef.current?.value ?? ''
    const invalidPassword = !password ? 'auth.login.passwordRequired'
      : Array.from(password).length > 128 ? 'auth.login.passwordMaxLength' : undefined
    setFieldErrors({
      identifier: identifier ? undefined : 'auth.login.identifierRequired',
      password: invalidPassword,
    })
    setError(undefined)
    if (!identifier || invalidPassword) {
      (!identifier ? identifierRef : passwordRef).current?.focus()
      return
    }

    submitting.current = true
    setLoading(true)
    let refocusPassword = false
    try {
      const result = await loginWithPassword(identifier, password)
      if (result.status === 'authenticated') {
        signIn(result.user)
      } else {
        rememberChallenge('login', result.challengeId, result.expiresIn)
        navigate('/login/2fa')
      }
    } catch (failure) {
      if (!(failure instanceof ApiError)) {
        setError('auth.error.network')
      } else if (failure.code === 'INVALID_CREDENTIALS') {
        setError('auth.error.invalid_credentials')
        refocusPassword = true
        if (passwordRef.current) passwordRef.current.value = ''
      } else if (failure.status === 429) {
        const locked = failure.code === 'LOGIN_LOCKED'
        setError(locked ? 'auth.error.login_locked' : 'auth.error.rate_limited')
        start(failure.retryAfter ?? (locked ? 900 : 60))
      } else {
        setError('auth.error.unavailable')
      }
    } finally {
      submitting.current = false
      setLoading(false)
      if (refocusPassword) window.requestAnimationFrame(() => passwordRef.current?.focus())
    }
  }

  return (
    <AuthPageLayout title={t('app.sections.login')}>
      {verified ? (
        <p role="status" className="mb-5 rounded-sm border border-success bg-success-100 px-3 py-2 type-body-sm text-ink">
          {t('auth.code.verified')}
        </p>
      ) : null}
      <form noValidate onSubmit={(event) => void submit(event)} aria-describedby={error ? 'login-error' : undefined}>
        <fieldset disabled={disabled} className="grid gap-5">
          <Input
            ref={identifierRef}
            name="identifier"
            label={t('auth.login.identifier')}
            autoComplete="username"
            autoCapitalize="none"
            maxLength={254}
            required
            error={fieldErrors.identifier ? t(fieldErrors.identifier) : undefined}
          />
          <PasswordInput
            ref={passwordRef}
            name="password"
            label={t('auth.login.password')}
            autoComplete="current-password"
            maxLength={256}
            required
            error={fieldErrors.password ? t(fieldErrors.password) : undefined}
          />
          <Button type="submit" size="lg" loading={loading} disabled={disabled}>
            {t('auth.login.submit')}
          </Button>
        </fieldset>
        {error ? (
          <p id="login-error" role="alert" className="mt-4 type-body-sm text-error">
            {t(error)}
          </p>
        ) : null}
        {remaining > 0 ? (
          <p role="timer" className="mt-2 type-caption text-ink-muted">
            {t('auth.retryAfter', { seconds: remaining })}
          </p>
        ) : null}
      </form>
      <div className="mt-7">
        <div aria-hidden="true" className="flex items-center">
          <span className="h-px flex-1 bg-border-subtle" />
        </div>
        <p className="mt-4 text-center type-body-sm text-ink-2">
          {t('auth.login.noAccount')}{' '}
          <Link
            to="/register"
            className="inline-flex min-h-11 items-center rounded-sm font-semibold text-teal-500 hover:underline focus-ring"
          >
            {t('auth.login.register')}
          </Link>
        </p>
      </div>
    </AuthPageLayout>
  )
}
