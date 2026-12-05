import { Skeleton } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'

export function AppLoading() {
  const { t } = useI18n()

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-screen items-center justify-center bg-bg-base px-4"
    >
      <div aria-hidden="true" className="w-full max-w-reading space-y-3">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
      </div>
      <span className="sr-only">{t('common.states.loading')}</span>
    </div>
  )
}
