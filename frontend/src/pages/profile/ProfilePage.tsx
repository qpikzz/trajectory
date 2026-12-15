import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/useAuth'
import { AppLoading } from '../../components/app/AppLoading'
import { PlanBadge } from '../../components/app/PlanBadge'
import { Button, Card, Icon, Input } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { ApiError } from '../../lib/api'
import { avatarIds, getProfile, saveProfile, type AvatarId, type Profile } from './api'

const achievementKeys = [
  'course_defined',
  'first_topic_mastered',
  'steady_rhythm',
  'no_debts',
  'balance',
] as const

function ProfileEditor({ initialProfile, userId }: { initialProfile: Profile; userId: string }) {
  const { t } = useI18n()
  const { updateDisplayName, updatePlan } = useAuth()
  const [profile, setProfile] = useState(initialProfile)
  const [displayName, setDisplayName] = useState(profile.display_name)
  const [avatarId, setAvatarId] = useState(profile.avatar_id)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string>()
  const request = useRef<AbortController | null>(null)
  const dirty = displayName !== profile.display_name || avatarId !== profile.avatar_id

  useEffect(() => () => request.current?.abort(), [])

  function editName(value: string) {
    setDisplayName(value)
    setSaved(false)
    setError(undefined)
  }

  function editAvatar(value: AvatarId) {
    setAvatarId(value)
    setSaved(false)
    setError(undefined)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!dirty || request.current) return

    const controller = new AbortController()
    request.current = controller
    setSaving(true)
    setSaved(false)
    setError(undefined)
    try {
      const updated = await saveProfile({
        ...(displayName !== profile.display_name ? { display_name: displayName } : {}),
        ...(avatarId !== profile.avatar_id ? { avatar_id: avatarId } : {}),
      }, controller.signal)
      if (controller.signal.aborted) return
      setProfile(updated)
      setDisplayName(updated.display_name)
      setAvatarId(updated.avatar_id)
      updateDisplayName(userId, updated.display_name)
      updatePlan(userId, updated.plan)
      setSaved(true)
    } catch (failure) {
      if (controller.signal.aborted) return
      const code = failure instanceof ApiError ? failure.code : ''
      switch (code) {
        case 'DISPLAY_NAME_INVALID': setError('profile.error.display_name_invalid'); break
        case 'AVATAR_INVALID': setError('profile.error.avatar_invalid'); break
        case 'RATE_LIMITED': setError('auth.error.rate_limited'); break
        default: setError('profile.error.save_failed')
      }
    } finally {
      request.current = null
      if (!controller.signal.aborted) setSaving(false)
    }
  }

  return (
    <Card className="study-panel study-identity space-y-6 border border-border">
      <div className="study-profile-band flex flex-wrap items-center gap-4">
        <img src={'/avatars/' + avatarId + '.svg'} alt="" width={64} height={64} className="size-16 rounded-full" />
        <p className="type-body font-medium text-ink">{'@' + profile.username}</p>
        {profile.plan_badge ? <PlanBadge plan={profile.plan_badge} /> :
          <span className="type-caption text-ink-muted">{t('profile.plan.free')}</span>}
        <span className="type-caption text-ink-muted">{t('profile.private')}</span>
      </div>
      <form className="space-y-6" onSubmit={(event) => void submit(event)}>
        <Input
          label={t('profile.display_name')}
          value={displayName}
          onChange={(event) => editName(event.target.value)}
          maxLength={128}
          autoComplete="nickname"
          required
          disabled={saving}
          error={error === 'profile.error.display_name_invalid' ? t(error) : undefined}
        />
        <fieldset disabled={saving} className="min-w-0">
          <legend className="mb-3 type-body-sm font-medium text-ink">{t('profile.avatar.title')}</legend>
          <div className="study-avatars grid grid-cols-2 gap-3 sm:grid-cols-4">
            {avatarIds.map((id) => (
              <label key={id} className="cursor-pointer">
                <input
                  className="peer sr-only"
                  type="radio"
                  name="avatar"
                  value={id}
                  checked={id === avatarId}
                  onChange={() => editAvatar(id)}
                />
                <span className="flex h-full flex-col items-center gap-2 rounded-sm border border-border px-2 py-3 peer-checked:border-teal-500 peer-checked:bg-teal-100 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-teal-500">
                  <img src={'/avatars/' + id + '.svg'} alt="" width={48} height={48} className="size-12 rounded-full" />
                  <span className="type-caption text-ink">{t('profile.avatar.' + id)}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={!dirty} loading={saving}>{t('profile.save')}</Button>
          {saved && <p role="status" className="type-body-sm text-ink">{t('profile.saved')}</p>}
          {error && error !== 'profile.error.display_name_invalid' && (
            <p role="alert" className="type-body-sm text-error">{t(error)}</p>
          )}
        </div>
      </form>
      <section className="border-t border-border pt-4">
        <h2 className="type-body-sm font-medium text-ink">{t('profile.tags.title')}</h2>
        <p className="mt-1 type-body-sm text-ink-muted">{t('profile.tags.empty')}</p>
      </section>
    </Card>
  )
}

function AchievementsSection() {
  const { t } = useI18n()

  return (
    <Card className="study-panel study-achievements space-y-4 border border-border">
      <div>
        <h2 className="type-h3 text-ink">{t('profile.achievements.title')}</h2>
        <p className="mt-1 type-body-sm text-ink-muted">{t('profile.achievements.description')}</p>
      </div>
      <ul className="study-achievement-list grid gap-3 sm:grid-cols-2">
        {achievementKeys.map((key) => (
          <li
            key={key}
            className="flex gap-3 rounded-sm border border-border-subtle bg-bg-raised p-3"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-pill bg-teal-100 text-teal-500">
              <Icon name="achievements" size={20} />
            </span>
            <span className="min-w-0">
              <span className="block type-body-sm font-medium text-ink">
                {t(`profile.achievements.items.${key}.title`)}
              </span>
              <span className="mt-1 block type-caption text-ink-2">
                {t(`profile.achievements.items.${key}.description`)}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <p className="type-caption text-ink-muted">{t('profile.achievements.hint')}</p>
    </Card>
  )
}

function ProfileContent({ userId }: { userId: string }) {
  const { t } = useI18n()
  const { updateDisplayName, updatePlan } = useAuth()
  const [state, setState] = useState<{ profile: Profile } | { error: true } | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void getProfile(controller.signal)
      .then((profile) => {
        if (controller.signal.aborted) return
        setState({ profile })
        updateDisplayName(userId, profile.display_name)
        updatePlan(userId, profile.plan)
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ error: true })
      })
    return () => controller.abort()
  }, [attempt, updateDisplayName, updatePlan, userId])

  return (
    <div className="study-page study-profile">
      <header className="study-heading"><h1 className="type-h2 text-ink">{t('app.sections.profile')}</h1></header>
      {state === null ? (
        <AppLoading />
      ) : 'error' in state ? (
        <Card className="study-panel space-y-3">
          <p role="alert" className="type-body-sm text-error">{t('profile.error.load_failed')}</p>
          <Button variant="secondary" onClick={() => { setState(null); setAttempt(attempt + 1) }}>
            {t('profile.retry')}
          </Button>
        </Card>
      ) : (
        <>
          <ProfileEditor initialProfile={state.profile} userId={userId} />
          <AchievementsSection />
        </>
      )}
    </div>
  )
}

export function ProfilePage() {
  const { user } = useAuth()
  return user ? <ProfileContent key={user.id} userId={user.id} /> : null
}
