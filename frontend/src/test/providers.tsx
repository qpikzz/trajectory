import type { ReactNode } from 'react'
import { ToastProvider } from '../components/ui'
import { I18nProvider } from '../i18n/I18nProvider'
import { ThemeProvider } from '../theme'

export function Providers({ children }: { children: ReactNode }) {
  return (
    <I18nProvider initialLocale="ru">
      <ThemeProvider initialMode="light">
        <ToastProvider>{children}</ToastProvider>
      </ThemeProvider>
    </I18nProvider>
  )
}
