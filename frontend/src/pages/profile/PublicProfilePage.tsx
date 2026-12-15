import { useEffect, useState, type ReactNode } from 'react'
import { PlanBadge } from '../../components/app/PlanBadge'
import { BrandLogo, Button, Icon, LanguageSwitcher, Skeleton, ThemeToggle } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { ApiError } from '../../lib/api'
import { Link } from '../../router/Link'
import {
  formatProfileDate,
  getPublicProfile,
  getThemes,
  type PublicProfile,
  type ThemeCatalogItem,
} from './api'
import { achievementTitle, avatarAltKey, backgroundClassName, defaultThemeId, frameClassName, interestLabel, themeClassName } from './visuals'

type PublicState =
  | { status: 'loading' }
  | { status: 'ready'; profile: PublicProfile }
  | { status: 'not_found' }
  | { status: 'rate_limited'; retryAfter: number | null }
  | { status: 'server_error' }

function PublicStatus({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <div className="public-studio-frost public-auth-panel mx-auto w-full max-w-xl text-center">
      <h1 className="public-panel-title">{title}</h1>
      <p className="mt-2 type-body text-ink-2">{description}</p>
      {action ? <div className="mt-5 flex flex-wrap justify-center gap-3">{action}</div> : null}
    </div>
  )
}

function PublicProfileBody({ profile, themes }: { profile: PublicProfile; themes: ThemeCatalogItem[] }) {
  const { t, locale } = useI18n()
  const knownTheme = themes.length === 0 || themes.some((theme) => theme.id === profile.theme_id)
  const themeId = knownTheme ? profile.theme_id : defaultThemeId

  return (
    <article
      className={[
        'profile-surface profile-public-card',
        themeClassName(themeId),
        backgroundClassName(profile.background_id),
      ].filter(Boolean).join(' ')}
    >
      <header className="profile-surface profile-public-band">
        <span className="profile-surface-texture" aria-hidden="true" />
        <span className="profile-surface-circles" aria-hidden="true"><span /><span /></span>
        <div className="profile-surface-inner">
          <div className="profile-identity">
            <span className={'profile-avatar-frame ' + frameClassName(profile.frame_id)}>
              <img
                src={'/avatars/' + profile.avatar_id + '.svg'}
                alt={t(avatarAltKey(profile.avatar_id))}
                width={96}
                height={96}
              />
            </span>
            <div className="min-w-0">
              <h1 className="type-h2 break-words">{profile.display_name}</h1>
              <p className="mt-1 type-body-sm opacity-80">{'@' + profile.username}</p>
              <div className="profile-badge-row mt-3">
                {profile.plan_badge
                  ? <PlanBadge plan={profile.plan_badge} />
                  : <span className="type-caption">{t('profile.plan.free')}</span>}
              </div>
            </div>
          </div>
        </div>
      </header>
      <div className="profile-public-content">
        {profile.interests.length > 0 ? (
          <section className="profile-public-section">
            <h2 className="type-h3 text-ink">{t('profile.interests.title')}</h2>
            <ul className="flex flex-wrap gap-2">
              {profile.interests.map((interest) => (
                <li key={interest.slug}>
                  <span
                    className={
                      'inline-flex min-h-8 items-center gap-1.5 rounded-pill px-3 type-caption ' +
                      (interest.is_primary ? 'bg-teal-500 text-ink-on-teal' : 'bg-teal-100 text-teal-500')
                    }
                  >
                    {interest.is_primary ? <Icon name="star" size={16} /> : null}
                    {interestLabel(interest, t)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <section className="profile-public-section">
          <h2 className="type-h3 text-ink">{t('profile.showcase.title')}</h2>
          {profile.showcase.length === 0 ? (
            <p className="type-body-sm text-ink-2">{t('profile.public.empty_showcase')}</p>
          ) : (
            <ul className="profile-showcase">
              {profile.showcase.map((item) => {
                const earned = formatProfileDate(item.earned_at, locale)
                return (
                  <li key={item.achievement_id} className="profile-showcase-item">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-pill bg-teal-100 text-teal-500">
                      <Icon name="achievements" size={20} />
                    </span>
                    <span className="min-w-0">
                      <span className="block type-body-sm font-medium text-ink">
                        {achievementTitle(t, item.title_key)}
                      </span>
                      {earned ? (
                        <time dateTime={item.earned_at} className="mt-1 block type-caption text-ink-muted">
                          {earned}
                        </time>
                      ) : null}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
    </article>
  )
}

export function PublicProfilePage({ token }: { token: string }) {
  const { t } = useI18n()
  const [state, setState] = useState<PublicState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [themes, setThemes] = useState<ThemeCatalogItem[]>([])
  const [remaining, setRemaining] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void getThemes(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setThemes(value)
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!token) {
      setState({ status: 'not_found' })
      return
    }
    const controller = new AbortController()
    setState({ status: 'loading' })
    void getPublicProfile(token, controller.signal)
      .then((profile) => {
        if (!controller.signal.aborted) setState({ status: 'ready', profile })
      })
      .catch((failure) => {
        if (controller.signal.aborted) return
        if (failure instanceof ApiError && (failure.status === 404 || failure.code === 'PUBLIC_PROFILE_NOT_FOUND')) {
          setState({ status: 'not_found' })
        } else if (failure instanceof ApiError && (failure.status === 429 || failure.code === 'RATE_LIMITED')) {
          setState({ status: 'rate_limited', retryAfter: failure.retryAfter })
        } else {
          setState({ status: 'server_error' })
        }
      })
    return () => controller.abort()
  }, [attempt, token])

  useEffect(() => {
    if (state.status !== 'rate_limited') return
    const initial = state.retryAfter ?? 0
    setRemaining(initial)
    if (initial <= 0) return
    const timer = setInterval(() => {
      setRemaining((value) => (value > 0 ? value - 1 : 0))
    }, 1000)
    return () => clearInterval(timer)
  }, [state])

  useEffect(() => {
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex,nofollow'
    document.head.appendChild(meta)
    return () => meta.remove()
  }, [])

  function retry() {
    setState({ status: 'loading' })
    setAttempt((value) => value + 1)
  }

  return (
    <div className="safe-viewport public-studio profile-public-page min-h-dvh text-ink">
      <a
        href="#profile-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10 focus-ring"
      >
        {t('profile.public.skip')}
      </a>
      <header className="profile-public-header public-studio-frame">
        <Link to="/" className="public-auth-brand motion-standard focus-ring rounded-sm hover:opacity-80">
          <BrandLogo size="lg" />
        </Link>
        <div className="public-auth-controls">
          <ThemeToggle />
          <span aria-hidden="true" className="h-5 w-px bg-border-subtle" />
          <LanguageSwitcher />
        </div>
      </header>
      <main id="profile-main" tabIndex={-1} className="public-studio-frame profile-public-main">
        {state.status === 'loading' ? (
          <div className="mx-auto w-full max-w-3xl" aria-busy="true">
            <div className="profile-surface profile-theme--default p-6">
              <div className="flex items-center gap-4">
                <Skeleton className="size-20 rounded-pill" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-6 w-1/2" />
                  <Skeleton className="h-4 w-1/3" />
                </div>
              </div>
            </div>
          </div>
        ) : state.status === 'not_found' ? (
          <PublicStatus
            title={t('profile.public.not_found')}
            description={t('profile.public.not_found_description')}
            action={<Link to="/" className="focus-ring inline-flex min-h-11 items-center rounded-sm px-4 type-body-sm font-medium text-teal-500 hover:underline">{t('profile.public.home')}</Link>}
          />
        ) : state.status === 'rate_limited' ? (
          <PublicStatus
            title={t('common.error.rate_limited')}
            description={remaining > 0 ? t('profile.public.retry_after', { seconds: remaining }) : t('profile.public.rate_limited_description')}
            action={remaining > 0 ? undefined : <Button variant="secondary" onClick={retry}>{t('profile.public.retry')}</Button>}
          />
        ) : state.status === 'server_error' ? (
          <PublicStatus
            title={t('common.error.internal')}
            description={t('profile.public.server_error_description')}
            action={<Button variant="secondary" onClick={retry}>{t('profile.public.retry')}</Button>}
          />
        ) : (
          <div className="mx-auto w-full max-w-3xl">
            <PublicProfileBody profile={state.profile} themes={themes} />
          </div>
        )}
      </main>
      <footer className="public-studio-frame public-auth-footer">
        <Link to="/privacy" className="min-h-11 rounded-sm py-3 type-body-sm text-ink-2 hover:underline focus-ring">
          {t('auth.legal.privacy')}
        </Link>
        <Link to="/terms" className="min-h-11 rounded-sm py-3 type-body-sm text-ink-2 hover:underline focus-ring">
          {t('auth.legal.terms')}
        </Link>
      </footer>
    </div>
  )
}
