import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  LOCALE_STORAGE_KEY,
  detectLocale,
  isLocale,
  translate,
  type Locale,
} from './catalog'
import { I18nContext } from './context'

interface I18nProviderProps {
  children: ReactNode
  initialLocale?: Locale
}

export function I18nProvider({ children, initialLocale }: I18nProviderProps) {
  const [locale, setLocaleState] = useState<Locale>(
    () => initialLocale ?? detectLocale(),
  )

  useEffect(() => {
    document.documentElement.lang = locale
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale)
  }, [locale])

  const setLocale = useCallback((nextLocale: Locale) => {
    if (isLocale(nextLocale)) {
      setLocaleState(nextLocale)
    }
  }, [])

  const value = useMemo(
    () => ({
      locale,
      setLocale,
      t: (key: string, params?: Record<string, string | number>) =>
        translate(locale, key, params),
    }),
    [locale, setLocale],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}
