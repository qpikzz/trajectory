import type { ReactNode } from 'react'
import { PlanBadge } from '../../components/app/PlanBadge'
import { useI18n } from '../../i18n/useI18n'
import { backgroundClassName, frameClassName, themeClassName } from './visuals'

export interface BannerProfile {
  avatar_id: string
  display_name: string
  username: string
  theme_id: string
  background_id: string | null
  frame_id: string | null
  plan_badge: 'plus' | 'pro' | null
}

export function ProfileBanner({
  profile,
  avatarPath,
  avatarAlt,
  status,
  children,
}: {
  profile: BannerProfile
  avatarPath: string
  avatarAlt: string
  status?: ReactNode
  children?: ReactNode
}) {
  const { t } = useI18n()

  return (
    <section
      className={[
        'profile-surface',
        themeClassName(profile.theme_id),
        backgroundClassName(profile.background_id),
      ].filter(Boolean).join(' ')}
    >
      <span className="profile-surface-texture" aria-hidden="true" />
      <span className="profile-surface-circles" aria-hidden="true"><span /><span /></span>
      <div className="profile-surface-inner">
        <div className="profile-identity">
          <span className={'profile-avatar-frame ' + frameClassName(profile.frame_id)}>
            <img src={avatarPath} alt={avatarAlt} width={96} height={96} />
          </span>
          <div className="min-w-0">
            <h2 className="type-h2 break-words">{profile.display_name}</h2>
            <p className="mt-1 type-body-sm opacity-80">{'@' + profile.username}</p>
            <div className="profile-badge-row mt-3">
              {profile.plan_badge ? (
                <PlanBadge plan={profile.plan_badge} />
              ) : (
                <span className="type-caption">{t('profile.plan.free')}</span>
              )}
              {status
                ? <span className="profile-status-chip type-caption">{status}</span>
                : null}
            </div>
          </div>
        </div>
        {children}
      </div>
    </section>
  )
}
