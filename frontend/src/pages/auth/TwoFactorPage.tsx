import { useState } from 'react'
import { resendLoginCode, verifyLoginCode } from '../../auth/api'
import { CODE_TTL_SECONDS, clearChallenge, peekChallenge, type PendingChallenge } from '../../auth/pending-challenge'
import { useAuth } from '../../auth/useAuth'
import { Checkbox } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../../router/Link'
import { Navigate } from '../../router/Navigate'
import { useRouter } from '../../router/useRouter'
import { AuthPageLayout } from './AuthPageLayout'
import { CodeEntryForm } from './CodeEntryForm'

export function TwoFactorPage() {
  const { t } = useI18n()
  const { signIn } = useAuth()
  const { navigate } = useRouter()
  const [challenge] = useState<PendingChallenge | null>(() => peekChallenge('login'))
  const [expiresAt, setExpiresAt] = useState(challenge?.expiresAt ?? 0)
  const [trustDevice, setTrustDevice] = useState(false)

  if (!challenge) {
    return <Navigate to="/login" replace />
  }

  async function verify(code: string) {
    const user = await verifyLoginCode(challenge!.challengeId, code, trustDevice)
    clearChallenge()
    signIn(user)
    navigate(user.onboardingCompleted ? '/' : '/onboarding', { replace: true })
  }

  async function resend() {
    await resendLoginCode(challenge!.challengeId)
  }

  function handleResent() {
    setExpiresAt(Date.now() + CODE_TTL_SECONDS * 1000)
  }

  return (
    <AuthPageLayout title={t('auth.code.twoFactor.title')}>
      <p className="mb-6 type-body text-ink-2">{t('auth.code.twoFactor.description')}</p>
      <CodeEntryForm
        submitLabel={t('auth.code.twoFactor.submit')}
        verify={verify}
        resend={resend}
        expiresAt={expiresAt}
        onResent={handleResent}
        expiredMessageKey="auth.code.expiredLogin"
        extra={(
          <Checkbox
            label={t('auth.code.trustDevice')}
            description={t('auth.code.trustDeviceHint')}
            checked={trustDevice}
            onChange={(event) => setTrustDevice(event.target.checked)}
          />
        )}
      />
      <p className="mt-6 type-body-sm text-ink-2">
        <Link
          to="/login"
          onClick={clearChallenge}
          className="inline-flex min-h-11 items-center rounded-sm font-semibold text-teal-500 hover:underline focus-ring"
        >
          {t('auth.code.twoFactor.backToLogin')}
        </Link>
      </p>
    </AuthPageLayout>
  )
}
