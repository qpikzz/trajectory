import { useEffect, useId, useRef, useState, type ComponentRef, type FormEvent, type ReactNode } from 'react'
import { ApiError } from '../../lib/api'
import { useI18n } from '../../i18n/useI18n'
import { useChallengeExpiry } from '../../auth/useChallengeExpiry'
import { useRetryLimit } from '../../auth/useRetryLimit'
import { Button } from '../../components/ui'
import { CodeInput } from './CodeInput'
import { emptyCode, type CodeCells } from './code-cells'

const RESEND_SECONDS = 60

type Status = 'idle' | 'error' | 'attempts' | 'invalid' | 'expired'

interface CodeEntryFormProps {
  submitLabel: string
  verify: (code: string) => Promise<void>
  resend: () => Promise<void>
  expiresAt: number
  onResent: () => void
  expiredMessageKey: string
  expiredAction?: ReactNode
  extra?: ReactNode
}

export function CodeEntryForm({
  submitLabel,
  verify,
  resend,
  expiresAt,
  onResent,
  expiredMessageKey,
  expiredAction,
  extra,
}: CodeEntryFormProps) {
  const { t } = useI18n()
  const messageId = useId()
  const hintId = useId()
  const inputRef = useRef<ComponentRef<typeof CodeInput>>(null)
  const submitting = useRef(false)
  const cooldownStarted = useRef(false)
  const [cells, setCells] = useState<CodeCells>(emptyCode)
  const [status, setStatus] = useState<Status>('idle')
  const [errorKey, setErrorKey] = useState<string>()
  const [loading, setLoading] = useState(false)
  const [resending, setResending] = useState(false)
  const [resendSent, setResendSent] = useState(false)
  const { remaining, start } = useRetryLimit()
  const expired = useChallengeExpiry(expiresAt)
  const effectiveStatus: Status = expired ? 'expired' : status

  useEffect(() => {
    if (cooldownStarted.current) return
    cooldownStarted.current = true
    start(RESEND_SECONDS)
  }, [start])

  const code = cells.join('')
  const blocked = loading || effectiveStatus === 'attempts' || effectiveStatus === 'invalid'
    || effectiveStatus === 'expired'
  const message = effectiveStatus === 'invalid' || effectiveStatus === 'expired'
    ? expiredMessageKey
    : errorKey
  const describedBy = [hintId, message ? messageId : null].filter(Boolean).join(' ')

  function focusFirst() {
    window.requestAnimationFrame(() => inputRef.current?.focus())
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (blocked || submitting.current) return
    if (code.length !== 6) {
      setStatus('error')
      setErrorKey('auth.code.required')
      focusFirst()
      return
    }

    submitting.current = true
    setLoading(true)
    setErrorKey(undefined)
    setResendSent(false)
    try {
      await verify(code)
    } catch (failure) {
      if (!(failure instanceof ApiError)) {
        setStatus('error')
        setErrorKey('auth.error.network')
      } else if (failure.code === 'CODE_INVALID') {
        setStatus('error')
        setErrorKey('auth.error.code_invalid')
        setCells(emptyCode())
        focusFirst()
      } else if (failure.code === 'CODE_ATTEMPTS_EXCEEDED') {
        setStatus('attempts')
        setErrorKey('auth.error.code_attempts_exceeded')
      } else if (failure.code === 'CHALLENGE_INVALID') {
        setStatus('invalid')
        setErrorKey(undefined)
      } else if (failure.status === 429) {
        setStatus('error')
        setErrorKey('auth.error.rate_limited')
        if (failure.retryAfter) start(failure.retryAfter)
      } else if (failure.status === 422) {
        setStatus('error')
        setErrorKey('auth.code.required')
      } else {
        setStatus('error')
        setErrorKey('auth.error.unavailable')
      }
    } finally {
      submitting.current = false
      setLoading(false)
    }
  }

  async function resendCode() {
    if (resending || remaining > 0 || loading) return
    setResending(true)
    setErrorKey(undefined)
    setResendSent(false)
    try {
      await resend()
      setStatus('idle')
      setCells(emptyCode())
      setResendSent(true)
      start(RESEND_SECONDS)
      onResent()
      focusFirst()
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'RESEND_TOO_SOON') {
        setStatus('error')
        setErrorKey('auth.error.resend_too_soon')
        start(failure.retryAfter ?? RESEND_SECONDS)
      } else if (failure instanceof ApiError && failure.status === 429) {
        setStatus('error')
        setErrorKey('auth.error.rate_limited')
        start(failure.retryAfter ?? RESEND_SECONDS)
      } else if (failure instanceof ApiError && failure.code === 'CHALLENGE_INVALID') {
        setStatus('invalid')
      } else {
        setStatus('error')
        setErrorKey(failure instanceof ApiError ? 'auth.error.unavailable' : 'auth.error.network')
      }
    } finally {
      setResending(false)
    }
  }

  return (
    <form noValidate onSubmit={(event) => void submit(event)}>
      <fieldset disabled={blocked} className="grid gap-5">
        <CodeInput
          ref={inputRef}
          value={cells}
          onChange={setCells}
          label={t('auth.code.label')}
          invalid={Boolean(message)}
          describedBy={describedBy}
          autoFocus
        />
        <p id={hintId} className="type-caption text-ink-muted">
          {t('auth.code.hint')}
        </p>
        {extra}
        <Button type="submit" size="lg" loading={loading} disabled={blocked}>
          {submitLabel}
        </Button>
      </fieldset>

      {message ? (
        <p id={messageId} role="alert" className="mt-4 type-body-sm text-error">
          {t(message)}
        </p>
      ) : null}

      {effectiveStatus === 'invalid' || effectiveStatus === 'expired' ? (
        expiredAction ? <div className="mt-4 type-body-sm">{expiredAction}</div> : null
      ) : null}

      <div className="mt-5 grid gap-2">
        <Button
          type="button"
          variant="secondary"
          size="lg"
          loading={resending}
          disabled={resending || remaining > 0 || loading || effectiveStatus === 'invalid' || effectiveStatus === 'expired'}
          onClick={() => void resendCode()}
        >
          {remaining > 0
            ? t('auth.code.resendIn', { seconds: remaining })
            : t('auth.code.resend')}
        </Button>
        {resendSent ? (
          <p role="status" className="type-body-sm text-success">
            {t('auth.code.resendSent')}
          </p>
        ) : null}
      </div>
    </form>
  )
}
