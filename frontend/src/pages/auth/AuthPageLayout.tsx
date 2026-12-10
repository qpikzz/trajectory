import type { ReactNode } from 'react'
import { BrandLogo, LanguageSwitcher, ThemeToggle } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../../router/Link'
import { cn } from '../../lib/cn'

export function AuthPageLayout({
  title,
  children,
  wide = false,
}: {
  title: string
  children: ReactNode
  wide?: boolean
}) {
  const { t } = useI18n()

  return (
    <div className="safe-viewport relative isolate flex min-h-dvh flex-col overflow-x-clip bg-bg-base text-ink">
      <a
        href="#auth-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10 focus-ring"
      >
        {t('auth.skipToContent')}
      </a>
      <header className="relative z-1 mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-5 sm:px-8">
        <Link to="/" className="inline-flex min-h-11 items-center rounded-sm focus-ring">
          <BrandLogo />
        </Link>
        <div className="flex items-center gap-2 rounded-pill border border-border-subtle bg-surface/80 p-1 shadow-1 backdrop-blur">
          <ThemeToggle />
          <span aria-hidden="true" className="h-5 w-px bg-border-subtle" />
          <LanguageSwitcher />
        </div>
      </header>

      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <span className="decor-circle decor-circle-coral decor-circle-lg -right-36 top-24" />
        <span className="decor-circle decor-circle-slate decor-circle-lg -left-36 bottom-10" />
      </div>

      <main
        id="auth-main"
        tabIndex={-1}
        className={cn(
          'mx-auto my-auto w-full px-4 py-8 sm:px-6 sm:py-12',
          wide ? 'max-w-3xl' : 'max-w-xl',
        )}
      >
        <div className="rounded-md border border-border-subtle bg-surface px-5 py-7 shadow-2 sm:px-9 sm:py-9">
          <h1 className="type-h2 mb-6">{title}</h1>
          {children}
        </div>
      </main>

      <footer className="mx-auto flex w-full max-w-6xl flex-wrap justify-center gap-x-6 gap-y-1 px-5 pb-5">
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
