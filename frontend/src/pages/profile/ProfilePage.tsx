import { useEffect, useState } from 'react'
import { useAuth } from '../../auth/useAuth'
import { AppLoading } from '../../components/app/AppLoading'
import { Button, Card } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import {
  getAvatars,
  getEarnedAchievements,
  getProfile,
  getThemes,
  getWalletCatalog,
  type AvatarCatalogItem,
  type EarnedAchievement,
  type Profile,
  type ThemeCatalogItem,
  type WalletCatalogItem,
} from './api'
import { avatarAltKey } from './visuals'
import { ProfileAppearance } from './ProfileAppearance'
import { ProfileBanner } from './ProfileBanner'
import { ProfileIdentity } from './ProfileIdentity'
import { ProfileInterests } from './ProfileInterests'
import { ProfilePrivacy } from './ProfilePrivacy'
import { ProfileShowcase } from './ProfileShowcase'
import { ProfileUsername } from './ProfileUsername'

interface Catalogs {
  themes: ThemeCatalogItem[]
  avatars: AvatarCatalogItem[]
  themeItems: WalletCatalogItem[] | null
  backgrounds: WalletCatalogItem[] | null
  frames: WalletCatalogItem[] | null
  achievements: EarnedAchievement[] | null
  achievementsFailed: boolean
}

const emptyCatalogs: Catalogs = {
  themes: [],
  avatars: [],
  themeItems: null,
  backgrounds: null,
  frames: null,
  achievements: null,
  achievementsFailed: false,
}

function avatarPath(avatars: AvatarCatalogItem[], avatarId: string): string {
  return avatars.find((item) => item.id === avatarId)?.asset_path ?? '/avatars/' + avatarId + '.svg'
}

function avatarAlt(avatars: AvatarCatalogItem[], avatarId: string, t: (key: string) => string): string {
  const key = avatars.find((item) => item.id === avatarId)?.alt_text_key ?? avatarAltKey(avatarId)
  return t(key)
}

function ProfileContent({ userId }: { userId: string }) {
  const { t } = useI18n()
  const { updateDisplayName, updatePlan } = useAuth()
  const [state, setState] = useState<{ profile: Profile } | { error: true } | null>(null)
  const [catalogs, setCatalogs] = useState<Catalogs>(emptyCatalogs)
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

  useEffect(() => {
    const controller = new AbortController()
    void Promise.allSettled([
      getThemes(controller.signal),
      getAvatars(controller.signal),
      getWalletCatalog('theme', controller.signal),
      getWalletCatalog('background', controller.signal),
      getWalletCatalog('frame', controller.signal),
      getEarnedAchievements(controller.signal),
    ]).then(([themes, avatars, themeItems, backgrounds, frames, achievements]) => {
      if (controller.signal.aborted) return
      setCatalogs({
        themes: themes.status === 'fulfilled' ? themes.value : [],
        avatars: avatars.status === 'fulfilled' ? avatars.value : [],
        themeItems: themeItems.status === 'fulfilled' ? themeItems.value : null,
        backgrounds: backgrounds.status === 'fulfilled' ? backgrounds.value : null,
        frames: frames.status === 'fulfilled' ? frames.value : null,
        achievements: achievements.status === 'fulfilled' ? achievements.value : null,
        achievementsFailed: achievements.status === 'rejected',
      })
    })
    return () => controller.abort()
  }, [attempt])

  function patchProfile(patch: Partial<Profile>) {
    setState((current) => {
      if (!current || 'error' in current) return current
      return { profile: { ...current.profile, ...patch } }
    })
  }

  function applyProfile(profile: Profile) {
    setState({ profile })
    updateDisplayName(userId, profile.display_name)
    updatePlan(userId, profile.plan)
  }

  return (
    <div className="study-page study-profile space-y-6">
      <header className="study-heading">
        <h1 className="type-h2 text-ink">{t('app.sections.profile')}</h1>
        <p className="mt-1 type-body-sm text-ink-2">{t('profile.description')}</p>
      </header>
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
          <ProfileBanner
            profile={state.profile}
            avatarPath={avatarPath(catalogs.avatars, state.profile.avatar_id)}
            avatarAlt={avatarAlt(catalogs.avatars, state.profile.avatar_id, t)}
            status={state.profile.privacy_mode === 'link' ? t('profile.visibility.link') : t('profile.visibility.private')}
          />
          <div className="grid gap-6 lg:grid-cols-2">
            <ProfileIdentity
              profile={state.profile}
              avatars={catalogs.avatars}
              userId={userId}
              onSaved={applyProfile}
            />
            <ProfileUsername
              profile={state.profile}
              userId={userId}
              onChanged={(username, nextChangeAt) => {
                patchProfile({ username, username_next_change_at: nextChangeAt })
              }}
            />
          </div>
          <ProfileAppearance
            profile={state.profile}
            themes={catalogs.themes}
            themeItems={catalogs.themeItems}
            backgrounds={catalogs.backgrounds}
            frames={catalogs.frames}
            onSaved={applyProfile}
          />
          <div className="grid gap-6 lg:grid-cols-2">
            <ProfileInterests interests={state.profile.interests} />
            <ProfileShowcase
              profile={state.profile}
              achievements={catalogs.achievements ?? []}
              loading={catalogs.achievements === null && !catalogs.achievementsFailed}
              failed={catalogs.achievementsFailed}
              onSaved={applyProfile}
            />
          </div>
          <ProfilePrivacy profile={state.profile} onChange={patchProfile} />
        </>
      )}
    </div>
  )
}

export function ProfilePage() {
  const { user } = useAuth()
  return user ? <ProfileContent key={user.id} userId={user.id} /> : null
}
