import { useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/useAuth'
import { Button, Card, Input } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { avatarIds, saveProfile, type AvatarCatalogItem, type AvatarId, type Profile } from './api'
import { profileErrorKey } from './errors'
import { avatarAltKey } from './visuals'

const fallbackAvatars: AvatarCatalogItem[] = avatarIds.map((id) => ({
  id,
  asset_path: '/avatars/' + id + '.svg',
  alt_text_key: avatarAltKey(id),
}))

export function ProfileIdentity({
  profile,
  avatars,
  userId,
  onSaved,
}: {
  profile: Profile
  avatars: AvatarCatalogItem[]
  userId: string
  onSaved: (profile: Profile) => void
}) {
  const { t } = useI18n()
  const { updateDisplayName, updatePlan } = useAuth()
  const catalog = avatars.length ? avatars : fallbackAvatars
  const [displayName, setDisplayName] = useState(profile.display_name)
  const [avatarId, setAvatarId] = useState<AvatarId>(profile.avatar_id)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [nameError, setNameError] = useState<string>()
  const [error, setError] = useState<string>()
  const inputRef = useRef<HTMLInputElement>(null)
  const dirty = displayName !== profile.display_name || avatarId !== profile.avatar_id

  function editName(value: string) {
    setDisplayName(value)
    setSaved(false)
    setNameError(undefined)
    setError(undefined)
  }

  function editAvatar(value: AvatarId) {
    setAvatarId(value)
    setSaved(false)
    setError(undefined)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!dirty || saving) return
    setSaving(true)
    setSaved(false)
    setNameError(undefined)
    setError(undefined)
    const controller = new AbortController()
    try {
      const updated = await saveProfile({
        ...(displayName !== profile.display_name ? { display_name: displayName } : {}),
        ...(avatarId !== profile.avatar_id ? { avatar_id: avatarId } : {}),
      }, controller.signal)
      setDisplayName(updated.display_name)
      setAvatarId(updated.avatar_id)
      updateDisplayName(userId, updated.display_name)
      updatePlan(userId, updated.plan)
      onSaved(updated)
      setSaved(true)
    } catch (failure) {
      const key = profileErrorKey(failure)
      if (key === 'profile.display_name_invalid') {
        setNameError(key)
        inputRef.current?.focus()
      } else {
        setError(key)
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="study-panel space-y-5 border border-border">
      <div>
        <h2 className="type-h3 text-ink">{t('profile.identity.title')}</h2>
        <p className="mt-1 type-body-sm text-ink-2">{t('profile.identity.description')}</p>
      </div>
      <form aria-label={t('profile.identity.title')} className="space-y-5" onSubmit={(event) => void submit(event)}>
        <Input
          ref={inputRef}
          label={t('profile.display_name')}
          value={displayName}
          onChange={(event) => editName(event.target.value)}
          maxLength={40}
          autoComplete="nickname"
          required
          disabled={saving}
          error={nameError ? t(nameError) : undefined}
        />
        <fieldset disabled={saving} className="min-w-0">
          <legend className="mb-3 type-body-sm font-medium text-ink">{t('profile.avatar.title')}</legend>
          <div className="study-avatars grid grid-cols-2 gap-3 sm:grid-cols-4">
            {catalog.map((avatar) => (
              <label key={avatar.id} className="cursor-pointer">
                <input
                  className="peer sr-only"
                  type="radio"
                  name="profile-avatar"
                  value={avatar.id}
                  checked={avatar.id === avatarId}
                  onChange={() => editAvatar(avatar.id)}
                />
                <span className="motion-standard flex h-full flex-col items-center gap-2 rounded-sm border border-border px-2 py-3 hover:border-teal-500 peer-checked:border-teal-500 peer-checked:bg-teal-100 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-teal-500">
                  <img src={avatar.asset_path} alt="" width={48} height={48} className="size-12 rounded-pill" />
                  <span className="type-caption text-ink">{t('profile.avatar.' + avatar.id)}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={!dirty} loading={saving}>{t('profile.save')}</Button>
          {saved ? <p role="status" className="type-body-sm text-ink">{t('profile.saved')}</p> : null}
          {error ? <p role="alert" className="type-body-sm text-error">{t(error)}</p> : null}
        </div>
      </form>
    </Card>
  )
}
