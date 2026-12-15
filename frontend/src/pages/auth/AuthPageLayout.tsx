import type { ReactNode } from 'react'
import { RouteField } from '../../components/decor/RouteField'
import { BrandLogo, LanguageSwitcher, ThemeToggle } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../../router/Link'
import { cn } from '../../lib/cn'

const routeHeading = {
  ru: 'Учёба по своему маршруту',
  en: 'Find your own way to learn',
  zh: '按自己的路线学习',
} as const

export function AuthPageLayout({
  title,
  children,
  wide = false,
  journey = false,
}: {
  title: string
  children: ReactNode
  wide?: boolean
  journey?: boolean
}) {
  const { locale, t } = useI18n()
  const split = journey

  return (
    <div className="safe-viewport public-studio public-auth flex min-h-dvh flex-col text-ink">
      <a
        href="#auth-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10 focus-ring"
      >
        {t('auth.skipToContent')}
      </a>
      <header className="public-studio-frame public-auth-header">
        <div className="public-auth-controls">
          <ThemeToggle />
          <span aria-hidden="true" className="h-5 w-px bg-border-subtle" />
          <LanguageSwitcher />
        </div>
      </header>

      <RouteField />

      <main
        id="auth-main"
        tabIndex={-1}
        className={cn(
          'public-studio-frame public-auth-main',
          split ? 'public-studio-split' : 'public-auth-reading',
          journey && 'public-auth-onboarding',
          !journey && (wide ? 'gateway gateway-wide' : 'gateway'),
        )}
      >
        {split ? (
          <div className="public-studio-plate" data-enter>
            <p className="public-studio-headline">{routeHeading[locale]}</p>
            <svg
              aria-hidden="true"
              focusable="false"
              className="public-studio-route"
              viewBox="0 0 550 410"
              fill="none"
            >
              <g stroke="currentColor" strokeWidth="1" opacity=".24">
                <ellipse cx="332" cy="244" rx="213" ry="105" transform="rotate(-28 332 244)" />
                <ellipse cx="332" cy="244" rx="176" ry="72" transform="rotate(-28 332 244)" />
                <path d="M58 289h480M332 86v320M98 377 505 158" strokeDasharray="3 8" />
              </g>
              <path d="M40 407C99 357 154 327 225 315c70-12 133-36 175-89 32-40 49-88 46-156" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              <g fill="currentColor">
                <circle cx="225" cy="315" r="5" />
                <circle cx="400" cy="226" r="5" />
                <circle cx="446" cy="70" r="6" />
              </g>
              <circle cx="446" cy="70" r="14" stroke="currentColor" opacity=".5" />
            </svg>
          </div>
        ) : null}
        <div className="public-studio-frost public-auth-panel">
          <Link to="/" className="public-auth-brand motion-standard focus-ring rounded-sm hover:opacity-80">
            <BrandLogo size="lg" className="type-h2" />
          </Link>
          <h1 className="public-panel-title">{title}</h1>
          {children}
        </div>
      </main>

      <footer className="public-studio-frame public-auth-footer">
        <Link to="/privacy" target="_blank" rel="noopener noreferrer" className="min-h-11 rounded-sm py-3 type-body-sm text-ink-2 hover:underline focus-ring">
          {t('auth.legal.privacy')}
        </Link>
        <Link to="/terms" target="_blank" rel="noopener noreferrer" className="min-h-11 rounded-sm py-3 type-body-sm text-ink-2 hover:underline focus-ring">
          {t('auth.legal.terms')}
        </Link>
      </footer>
    </div>
  )
}
