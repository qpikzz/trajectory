import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { AuthProvider } from '../auth/AuthProvider'
import type { AuthSnapshot } from '../auth/types'
import { ToastProvider } from '../components/ui'
import { I18nProvider } from '../i18n/I18nProvider'
import { RouterProvider } from '../router/RouterProvider'
import { ThemeProvider } from '../theme'

export const authenticatedUser: AuthSnapshot = {
  status: 'authenticated',
  user: {
    id: 'user-1',
    username: 'student',
    displayName: 'Student',
    role: 'user',
    plan: 'free',
    onboardingCompleted: true,
  },
}

interface RenderWithProvidersOptions {
  initialPath?: string
  auth?: AuthSnapshot
  locale?: 'ru' | 'en' | 'zh'
}

export function renderWithProviders(
  ui: ReactNode,
  {
    initialPath = '/',
    auth = authenticatedUser,
    locale = 'ru',
  }: RenderWithProvidersOptions = {},
) {
  return render(
    <I18nProvider initialLocale={locale}>
      <ThemeProvider>
        <ToastProvider>
          <RouterProvider initialPath={initialPath}>
            <AuthProvider initialState={auth}>{ui}</AuthProvider>
          </RouterProvider>
        </ToastProvider>
      </ThemeProvider>
    </I18nProvider>,
  )
}
