import { useState } from 'react'
import { Button, Card, Icon } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import {
  planRank,
  saveProfile,
  type Plan,
  type Profile,
  type ThemeCatalogItem,
  type WalletCatalogItem,
} from './api'
import { profileSlotErrorKey } from './errors'
import { backgroundClassName, frameClassName, themeClassName } from './visuals'

function allowed(plan: Plan, required: Exclude<Plan, 'free'> | null, owned: boolean): boolean {
  return owned || planRank(plan) >= (required ? planRank(required) : 0)
}

function ThemeOption({
  theme,
  selected,
  locked,
  onSelect,
}: {
  theme: ThemeCatalogItem
  selected: boolean
  locked: boolean
  onSelect: () => void
}) {
  const { t } = useI18n()
  return (
    <label className="profile-option" data-selected={selected} data-disabled={locked}>
      <input
        className="peer sr-only"
        type="radio"
        name="profile-theme"
        value={theme.id}
        checked={selected}
        disabled={locked}
        onChange={onSelect}
      />
      <span className="profile-option-body">
        <span className={'profile-theme-preview ' + themeClassName(theme.id)} aria-hidden="true" />
        <span className="profile-option-label">
          <span className="type-body-sm font-medium">{t(theme.name_key)}</span>
          {locked ? (
            <span className="inline-flex items-center gap-1 type-caption text-ink-2">
              <Icon name="lock" size={16} />
              {t('profile.plan.' + theme.required_plan)}
            </span>
          ) : selected ? <Icon name="check" size={16} /> : null}
        </span>
      </span>
    </label>
  )
}

function CosmeticOption({
  name,
  value,
  selected,
  locked,
  label,
  themeId,
  preview,
  assetId,
  avatarId,
  onSelect,
}: {
  name: string
  value: string
  selected: boolean
  locked: boolean
  label: string
  themeId: string
  preview: 'background' | 'frame'
  assetId: string | null
  avatarId: string
  onSelect: () => void
}) {
  return (
    <label className="profile-option" data-selected={selected} data-disabled={locked}>
      <input
        className="peer sr-only"
        type="radio"
        name={name}
        value={value}
        checked={selected}
        disabled={locked}
        onChange={onSelect}
      />
      <span className="profile-option-body">
        <span className={'profile-theme-preview ' + themeClassName(themeId)} aria-hidden="true">
          {preview === 'background' ? (
            <span className={'profile-surface-texture ' + backgroundClassName(assetId)} />
          ) : (
            <span className={'profile-avatar-frame profile-frame-preview ' + frameClassName(assetId)}>
              <img src={'/avatars/' + avatarId + '.svg'} alt="" />
            </span>
          )}
        </span>
        <span className="profile-option-label">
          <span className="type-body-sm font-medium">{label}</span>
          {locked ? <Icon name="lock" size={16} /> : selected ? <Icon name="check" size={16} /> : null}
        </span>
      </span>
    </label>
  )
}

function CosmeticPicker({
  profile,
  title,
  hint,
  items,
  value,
  name,
  themeId,
  preview,
  onSelect,
}: {
  profile: Profile
  title: string
  hint: string
  items: WalletCatalogItem[] | null
  value: string | null
  name: string
  themeId: string
  preview: 'background' | 'frame'
  onSelect: (value: string | null) => void
}) {
  const { t } = useI18n()

  if (items === null) {
    return (
      <div className="space-y-2">
        <h3 className="type-body-sm font-medium text-ink">{title}</h3>
        <p role="status" className="type-body-sm text-ink-2">{t('profile.cosmetics.unavailable')}</p>
        {value !== null ? (
          <Button variant="secondary" size="sm" onClick={() => onSelect(null)}>
            {t('profile.cosmetics.reset')}
          </Button>
        ) : null}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div>
        <h3 className="type-body-sm font-medium text-ink">{title}</h3>
        <p className="mt-1 type-caption text-ink-muted">{hint}</p>
      </div>
      <div className="profile-picker">
        <CosmeticOption
          name={name}
          value="default"
          selected={value === null || value === preview + '_default'}
          locked={false}
          label={t('profile.' + preview + '.default')}
          themeId={themeId}
          preview={preview}
          assetId={null}
          avatarId={profile.avatar_id}
          onSelect={() => onSelect(null)}
        />
        {items.filter((item) => item.profile_asset_id !== null && item.profile_asset_id !== preview + '_default').map((item) => {
          const locked = !allowed(profile.plan, item.plan_exclusive, item.owned)
          const id = item.profile_asset_id as string
          return (
            <CosmeticOption
              key={item.id}
              name={name}
              value={id}
              selected={value === id}
              locked={locked}
              label={t(item.name_key)}
              themeId={themeId}
              preview={preview}
              assetId={id}
              avatarId={profile.avatar_id}
              onSelect={() => onSelect(id)}
            />
          )
        })}
      </div>
    </div>
  )
}

export function ProfileAppearance({
  profile,
  themes,
  themeItems,
  backgrounds,
  frames,
  onSaved,
}: {
  profile: Profile
  themes: ThemeCatalogItem[]
  themeItems: WalletCatalogItem[] | null
  backgrounds: WalletCatalogItem[] | null
  frames: WalletCatalogItem[] | null
  onSaved: (profile: Profile) => void
}) {
  const { t } = useI18n()
  const fallbackTheme: ThemeCatalogItem = {
    id: profile.theme_id,
    name_key: 'profile.theme.current',
    background_token: '',
    accent_token: '',
    frame_token: '',
    required_plan: null,
  }
  const themeOptions = themes.length ? themes : [fallbackTheme]
  const ownedThemes = new Set(
    (themeItems ?? [])
      .filter((item) => item.owned && item.profile_asset_id !== null)
      .map((item) => item.profile_asset_id as string),
  )
  const [themeId, setThemeId] = useState(profile.theme_id)
  const [backgroundId, setBackgroundId] = useState(profile.background_id)
  const [frameId, setFrameId] = useState(profile.frame_id)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string>()
  const dirty = themeId !== profile.theme_id
    || backgroundId !== profile.background_id
    || frameId !== profile.frame_id

  function edit(setter: (value: string | null) => void, value: string | null) {
    setter(value)
    setSaved(false)
    setError(undefined)
  }

  async function save() {
    if (!dirty || saving) return
    const changedSlots = {
      background: backgroundId !== profile.background_id,
      frame: frameId !== profile.frame_id,
    }
    setSaving(true)
    setSaved(false)
    setError(undefined)
    try {
      const updated = await saveProfile({
        ...(themeId !== profile.theme_id ? { theme_id: themeId } : {}),
        ...(backgroundId !== profile.background_id ? { background_id: backgroundId } : {}),
        ...(frameId !== profile.frame_id ? { frame_id: frameId } : {}),
      }, new AbortController().signal)
      setThemeId(updated.theme_id)
      setBackgroundId(updated.background_id)
      setFrameId(updated.frame_id)
      onSaved(updated)
      setSaved(true)
    } catch (failure) {
      setError(profileSlotErrorKey(failure, changedSlots))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="study-panel space-y-6 border border-border">
      <div>
        <h2 className="type-h3 text-ink">{t('profile.appearance.title')}</h2>
        <p className="mt-1 type-body-sm text-ink-2">{t('profile.appearance.description')}</p>
      </div>
      <fieldset disabled={saving} className="min-w-0 space-y-3">
        <legend className="type-body-sm font-medium text-ink">{t('profile.theme.title')}</legend>
        <p className="type-caption text-ink-muted">{t('profile.theme.description')}</p>
        <div className="profile-picker">
          {themeOptions.map((theme) => (
            <ThemeOption
              key={theme.id}
              theme={theme}
              selected={themeId === theme.id}
              locked={!allowed(profile.plan, theme.required_plan, ownedThemes.has(theme.id))}
              onSelect={() => {
                setThemeId(theme.id)
                setSaved(false)
                setError(undefined)
              }}
            />
          ))}
        </div>
        {themeItems === null ? (
          <p role="status" className="type-caption text-ink-muted">{t('profile.cosmetics.themes_unavailable')}</p>
        ) : null}
      </fieldset>
      <CosmeticPicker
        profile={profile}
        title={t('profile.background.title')}
        hint={t('profile.background.description')}
        items={backgrounds}
        value={backgroundId}
        name="profile-background"
        themeId={themeId}
        preview="background"
        onSelect={(value) => edit(setBackgroundId, value)}
      />
      <CosmeticPicker
        profile={profile}
        title={t('profile.frame.title')}
        hint={t('profile.frame.description')}
        items={frames}
        value={frameId}
        name="profile-frame"
        themeId={themeId}
        preview="frame"
        onSelect={(value) => edit(setFrameId, value)}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => void save()} disabled={!dirty} loading={saving}>{t('profile.save')}</Button>
        {saved ? <p role="status" className="type-body-sm text-ink">{t('profile.saved')}</p> : null}
        {error ? <p role="alert" className="type-body-sm text-error">{t(error)}</p> : null}
      </div>
    </Card>
  )
}
