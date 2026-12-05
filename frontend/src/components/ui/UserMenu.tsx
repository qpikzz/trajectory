import { useState } from 'react'
import { useI18n } from '../../i18n/useI18n'
import type { Locale } from '../../i18n/catalog'
import { ThemeToggle } from './ThemeToggle'
import { Button } from './Button'

export function UserMenu() {
  const { t, locale, setLocale } = useI18n()

  const [isLoggingOut, setLoggingOut] = useState(false)

  const handleLogout = async () => {
    const csrfMatch = document.cookie.match(/(?:^|; )csrf=([^;]+)/)
    const csrfToken = csrfMatch ? decodeURIComponent(csrfMatch[1]) : ''

    setLoggingOut(true)
    try {
      const response = await fetch('/api/v1/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfToken,
        },
      })

      if (response.ok) {
        // Clear client-side state
        try {
          localStorage.removeItem('trajectory.locale')
          localStorage.removeItem('trajectory.theme')
        } catch {
          // ignore
        }
        try {
          sessionStorage.clear()
        } catch {
          // ignore
        }

        // Clear Service Worker caches (authenticated responses must not persist)
        if ('caches' in window) {
          try {
            const cacheNames = await caches.keys()
            await Promise.all(cacheNames.map((name) => caches.delete(name)))
          } catch {
            // ignore
          }
        }

        window.location.href = '/'
      }
    } finally {
      setLoggingOut(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 p-6 md:p-8">
      <h2 className="text-xl font-bold text-ink">{t('common.labels.userMenu')}</h2>

      <div className="flex flex-col sm:flex-row items-center gap-4">
        {/* Avatar placeholder */}
        <div className="w-10 h-10 rounded-full bg-surface border border-border-subtle flex items-center justify-center">
          <span className="text-2xl font-semibold text-ink">{t('common.labels.name')}</span>
        </div>

        {/* Theme toggle */}
        <ThemeToggle />

        {/* Language selector */}
        <div className="flex flex-col sm:flex-row items-center gap-2">
          <span className="type-caption text-ink-2">{t('common.labels.language')}</span>
          <select
            value={locale}
            onChange={(event) => {
              const nextLocale = event.target.value as Locale
              if (setLocale) {
                setLocale(nextLocale)
              }
            }}
            className="border border-border-subtle rounded-sm px-2 py-1 text-ink-2 sm:w-full sm:pl-3 bg-transparent sm:bg-surface"
          >
            {Object.entries(LOCALE_LABELS).map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <Button
          variant="destructive"
          onClick={handleLogout}
          loading={isLoggingOut}
          disabled={isLoggingOut}
        >
          {t('common.logout')}
        </Button>
      </div>
    </div>
  )
}

const LOCALE_LABELS: Record<Locale, string> = {
  ru: 'Русский',
  en: 'English',
  zh: '中文',
}