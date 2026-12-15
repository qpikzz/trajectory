import { useEffect, useState } from 'react'
import { Button, Card, Checkbox, Icon, Modal } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import {
  createShareLink,
  getPublicSharingVersion,
  revokeShareLink,
  type Profile,
} from './api'
import { profileErrorKey } from './errors'

const visibleFields = [
  'display_name', 'username', 'avatar', 'interests', 'theme',
  'background', 'frame', 'showcase', 'plan_badge',
] as const

export function ProfilePrivacy({
  profile,
  onChange,
}: {
  profile: Profile
  onChange: (patch: Partial<Profile>) => void
}) {
  const { t, locale } = useI18n()
  const [consentOpen, setConsentOpen] = useState(false)
  const [revokeOpen, setRevokeOpen] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [version, setVersion] = useState<string | null>(null)
  const [versionLoading, setVersionLoading] = useState(false)
  const [busy, setBusy] = useState<'create' | 'revoke' | null>(null)
  const [error, setError] = useState<string>()
  const [status, setStatus] = useState<string>()
  const shared = profile.privacy_mode === 'link' && Boolean(profile.share_url)

  useEffect(() => {
    if (!consentOpen) return
    const controller = new AbortController()
    setVersionLoading(true)
    setVersion(null)
    getPublicSharingVersion(locale, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setVersion(value)
      })
      .finally(() => {
        if (!controller.signal.aborted) setVersionLoading(false)
      })
    return () => controller.abort()
  }, [consentOpen, locale])

  function openConsent() {
    setConfirm(false)
    setError(undefined)
    setConsentOpen(true)
  }

  async function create() {
    setBusy('create')
    setError(undefined)
    try {
      const link = await createShareLink(new AbortController().signal)
      onChange({ privacy_mode: 'link', share_url: link.share_url })
      setConsentOpen(false)
      setConfirm(false)
      setStatus('profile.share.active')
    } catch (failure) {
      setError(profileErrorKey(failure))
    } finally {
      setBusy(null)
    }
  }

  async function rotate() {
    setBusy('create')
    setError(undefined)
    try {
      const link = await createShareLink(new AbortController().signal)
      onChange({ privacy_mode: 'link', share_url: link.share_url })
      setStatus('profile.share.rotated')
    } catch (failure) {
      setError(profileErrorKey(failure))
    } finally {
      setBusy(null)
    }
  }

  async function revoke() {
    setBusy('revoke')
    setError(undefined)
    try {
      await revokeShareLink(new AbortController().signal)
      onChange({ privacy_mode: 'private', share_url: null })
      setRevokeOpen(false)
      setStatus('profile.share.revoked')
    } catch (failure) {
      setError(profileErrorKey(failure))
    } finally {
      setBusy(null)
    }
  }

  async function copy() {
    if (!profile.share_url) return
    setError(undefined)
    try {
      const absolute = new URL(profile.share_url, window.location.origin).toString()
      await navigator.clipboard.writeText(absolute)
      setStatus('profile.share.copied')
    } catch {
      setError('profile.share.copy_failed')
    }
  }

  return (
    <Card className="study-panel space-y-4 border border-border">
      <div>
        <h2 className="type-h3 text-ink">{t('profile.share.title')}</h2>
        <p className="mt-1 type-body-sm text-ink-2">{t('profile.share.description')}</p>
      </div>
      {shared ? (
        <div className="space-y-3">
          <p className="inline-flex items-center gap-2 type-body-sm font-medium text-ink">
            <Icon name="unlock" size={20} />
            {t('profile.share.active_label')}
          </p>
          <div className="flex flex-wrap items-center gap-2 rounded-sm border border-border bg-bg-raised p-2">
            <code className="min-w-0 flex-1 truncate type-body-sm text-ink">{profile.share_url}</code>
            <Button variant="secondary" size="sm" onClick={() => void copy()}>
              {t('profile.share.copy')}
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" loading={busy === 'create'} onClick={() => void rotate()}>
              {t('profile.share.rotate')}
            </Button>
            <Button variant="destructive" size="sm" onClick={() => { setError(undefined); setRevokeOpen(true) }}>
              {t('profile.share.revoke')}
            </Button>
          </div>
          <p className="type-caption text-ink-muted">{t('profile.share.link_note')}</p>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="type-body-sm text-ink-2">{t('profile.share.private_description')}</p>
          <Button onClick={openConsent}>{t('profile.share.enable')}</Button>
        </div>
      )}
      {status ? <p role="status" className="type-body-sm text-ink">{t(status)}</p> : null}
      {error && !consentOpen && !revokeOpen ? (
        <p role="alert" className="type-body-sm text-error">{t(error)}</p>
      ) : null}
      <a
        href="/settings#privacy"
        className="focus-ring inline-flex min-h-9 items-center type-body-sm font-medium text-teal-500 underline-offset-4 hover:underline"
      >
        {t('profile.share.privacy_settings')}
      </a>

      <Modal
        open={consentOpen}
        onClose={() => setConsentOpen(false)}
        title={t('profile.share.confirm_title')}
        footer={(
          <>
            <Button variant="secondary" onClick={() => setConsentOpen(false)}>{t('common.actions.cancel')}</Button>
            <Button disabled={!confirm} loading={busy === 'create'} onClick={() => void create()}>
              {t('profile.share.confirm')}
            </Button>
          </>
        )}
      >
        <div className="space-y-4">
          <p>{t('profile.share.confirm_intro')}</p>
          <ul className="space-y-1">
            {visibleFields.map((field) => (
              <li key={field} className="flex items-start gap-2">
                <Icon name="check" size={16} />
                <span>{t('profile.share.field.' + field)}</span>
              </li>
            ))}
          </ul>
          <p className="type-caption text-ink-muted">
            {versionLoading
              ? t('profile.share.version_loading')
              : version
                ? t('profile.share.version', { version })
                : t('profile.share.version_unavailable')}
          </p>
          <Checkbox
            label={t('profile.share.confirm_checkbox')}
            checked={confirm}
            onChange={(event) => setConfirm(event.target.checked)}
          />
          {error ? <p role="alert" className="type-body-sm text-error">{t(error)}</p> : null}
        </div>
      </Modal>

      <Modal
        open={revokeOpen}
        onClose={() => setRevokeOpen(false)}
        title={t('profile.share.revoke_title')}
        footer={(
          <>
            <Button variant="secondary" onClick={() => setRevokeOpen(false)}>{t('common.actions.cancel')}</Button>
            <Button variant="destructive" loading={busy === 'revoke'} onClick={() => void revoke()}>
              {t('profile.share.revoke')}
            </Button>
          </>
        )}
      >
        <div className="space-y-3">
          <p>{t('profile.share.revoke_description')}</p>
          {error ? <p role="alert" className="type-body-sm text-error">{t(error)}</p> : null}
        </div>
      </Modal>
    </Card>
  )
}
