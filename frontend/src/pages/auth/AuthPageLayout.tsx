import type { ReactNode } from 'react'
import { RouteField } from '../../components/decor/RouteField'
import { BrandLogo, LanguageSwitcher, ThemeToggle } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../../router/Link'
import { cn } from '../../lib/cn'

export function AuthPageLayout({
  title,
  children,
  wide = false,
  journey,
}: {
  title: string
  children: ReactNode
  wide?: boolean
  journey?: ReactNode
}) {
  const { t } = useI18n()
  const split = Boolean(journey)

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
          split && 'public-auth-onboarding',
          !journey && (wide ? 'gateway gateway-wide' : 'gateway'),
        )}
      >
        {journey}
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
