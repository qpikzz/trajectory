import { useState } from 'react'
import { resendRegistrationCode, verifyRegistrationCode } from '../../auth/api'
import { CODE_TTL_SECONDS, clearChallenge, peekChallenge, type PendingChallenge } from '../../auth/pending-challenge'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../../router/Link'
import { useRouter } from '../../router/useRouter'
import { AuthPageLayout } from './AuthPageLayout'
import { CodeEntryForm } from './CodeEntryForm'

export function VerifyEmailPage() {
  const { t } = useI18n()
  const { navigate } = useRouter()
  const [challenge] = useState<PendingChallenge | null>(() => peekChallenge('registration'))
  const [expiresAt, setExpiresAt] = useState(challenge?.expiresAt ?? 0)

  if (!challenge) {
    return (
      <AuthPageLayout title={t('auth.code.verifyEmail.title')}>
        <p role="alert" className="type-body text-ink-2">
          {t('auth.code.verifyEmail.challengeMissing')}
        </p>
        <p className="mt-5 type-body-sm text-ink-2">
          <Link
            to="/register"
            className="inline-flex min-h-11 items-center rounded-sm font-semibold text-teal-500 hover:underline focus-ring"
          >
            {t('auth.code.verifyEmail.startOver')}
          </Link>
        </p>
      </AuthPageLayout>
    )
  }

  async function verify(code: string) {
    await verifyRegistrationCode(challenge!.challengeId, code)
    clearChallenge()
    navigate('/login?verified=1', { replace: true })
  }

  async function resend() {
    await resendRegistrationCode(challenge!.challengeId)
  }

  function handleResent() {
    setExpiresAt(Date.now() + CODE_TTL_SECONDS * 1000)
  }

  return (
    <AuthPageLayout title={t('auth.code.verifyEmail.title')}>
      <p className="mb-6 type-body text-ink-2">{t('auth.code.verifyEmail.description')}</p>
      <CodeEntryForm
        submitLabel={t('auth.code.verifyEmail.submit')}
        verify={verify}
        resend={resend}
        expiresAt={expiresAt}
        onResent={handleResent}
        expiredMessageKey="auth.code.expiredEmail"
        expiredAction={(
          <Link
            to="/register"
            onClick={clearChallenge}
            className="inline-flex min-h-11 items-center rounded-sm font-semibold text-teal-500 hover:underline focus-ring"
          >
            {t('auth.code.verifyEmail.startOver')}
          </Link>
        )}
      />
      <p className="mt-6 type-body-sm text-ink-2">
        <Link
          to="/register"
          onClick={clearChallenge}
          className="inline-flex min-h-11 items-center rounded-sm font-semibold text-teal-500 hover:underline focus-ring"
        >
          {t('auth.code.verifyEmail.changeData')}
        </Link>
      </p>
    </AuthPageLayout>
  )
}
