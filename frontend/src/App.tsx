import { useEffect } from 'react'
import { BrandLogo, ThemeToggle } from './components/ui'
import { useI18n } from './i18n/useI18n'
import { UiKitPage } from './pages/dev/UiKitPage'

function App() {
  const { t } = useI18n()
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  const showUiKit = import.meta.env.DEV && path === '/dev/ui-kit'

  useEffect(() => {
    document.title = t('common.brand.name')
  }, [t])

  if (showUiKit) {
    return <UiKitPage />
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-bg-base px-4 py-10 text-ink md:px-8">
      <div
        aria-hidden="true"
        className="decor-circle decor-circle-coral decor-circle-lg -right-16 top-10"
      />
      <div
        aria-hidden="true"
        className="decor-circle decor-circle-slate decor-circle-md -left-10 bottom-16"
      />

      <div className="relative mx-auto flex max-w-auth flex-col gap-6">
        <div className="flex justify-end">
          <ThemeToggle />
        </div>

        <div className="glass flex flex-col gap-4 p-6 md:p-8">
          <p className="type-caption text-ink-muted">
            {t('common.home.tagline')}
          </p>
          <h1 className="type-display">
            <BrandLogo size="lg" />
          </h1>
          <p className="type-body text-ink-2">{t('common.home.description')}</p>

          {import.meta.env.DEV ? (
            <a
              className="focus-ring type-button text-teal-500 underline underline-offset-4 hover:text-primary-hover"
              href="/dev/ui-kit"
            >
              {t('common.home.uiKitLink')}
            </a>
          ) : null}
        </div>
      </div>
    </main>
  )
}

export default App
