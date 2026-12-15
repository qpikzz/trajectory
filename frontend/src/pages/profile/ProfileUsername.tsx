import { useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/useAuth'
import { Button, Card, Input } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { changeUsername, formatProfileDate, type Profile } from './api'
import { profileErrorKey } from './errors'

export function ProfileUsername({
  profile,
  userId,
  onChanged,
}: {
  profile: Profile
  userId: string
  onChanged: (username: string, nextChangeAt: string | null) => void
}) {
  const { t, locale } = useI18n()
  const { updateUsername } = useAuth()
  const [username, setUsername] = useState(profile.username)
  const [nextChangeAt, setNextChangeAt] = useState(profile.username_next_change_at)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string>()
  const nextChange = formatProfileDate(nextChangeAt, locale)
  const dirty = username !== profile.username

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!dirty || saving) return
    setSaving(true)
    setSaved(false)
    setError(undefined)
    try {
      const result = await changeUsername(username, new AbortController().signal)
      setUsername(result.username)
      setNextChangeAt(result.username_next_change_at)
      updateUsername(userId, result.username)
      onChanged(result.username, result.username_next_change_at)
      setSaved(true)
    } catch (failure) {
      setError(profileErrorKey(failure))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="study-panel space-y-4 border border-border">
      <div>
        <h2 className="type-h3 text-ink">{t('profile.username.title')}</h2>
        <p className="mt-1 type-body-sm text-ink-2">
          {nextChange
            ? t('profile.username.next_change', { date: nextChange })
            : t('profile.username.available_now')}
        </p>
      </div>
      <form aria-label={t('profile.username.title')} className="space-y-4" onSubmit={(event) => void submit(event)}>
        <Input
          label={t('profile.username.label')}
          value={username}
          onChange={(event) => {
            setUsername(event.target.value)
            setSaved(false)
            setError(undefined)
          }}
          pattern="[a-z][a-z0-9_]{2,19}"
          maxLength={20}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          disabled={saving}
          error={error ? t(error) : undefined}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={!dirty} loading={saving}>{t('profile.save')}</Button>
          {saved ? <p role="status" className="type-body-sm text-ink">{t('profile.username.saved')}</p> : null}
        </div>
      </form>
    </Card>
  )
}
