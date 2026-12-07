import type { Locale } from '../../i18n/catalog'
import { supportedLocales, translate } from '../../i18n/catalog'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'

function Flag({ locale }: { locale: Locale }) {
  if (locale === 'ru') {
    return (
      <span
        aria-hidden="true"
        className="flex h-4 w-6 flex-col overflow-hidden rounded-flag border border-border-subtle"
      >
        <span className="flex-1 bg-flag-white" />
        <span className="flex-1 bg-flag-blue" />
        <span className="flex-1 bg-flag-red" />
      </span>
    )
  }

  if (locale === 'zh') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 24 16"
        className="h-4 w-6 rounded-flag border border-border-subtle"
      >
        <rect width="24" height="16" className="fill-flag-cn-red" />
        <polygon
          points="5,3 5.9,5.6 8.6,5.6 6.4,7.2 7.2,9.8 5,8.2 2.8,9.8 3.6,7.2 1.4,5.6 4.1,5.6"
          className="fill-flag-cn-yellow"
        />
      </svg>
    )
  }

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 16"
      className="h-4 w-6 rounded-flag border border-border-subtle"
    >
      <rect width="24" height="16" className="fill-flag-uk-blue" />
      <path d="M0 0l24 16M24 0L0 16" className="stroke-flag-white" strokeWidth="3.2" />
      <path d="M0 0l24 16M24 0L0 16" className="stroke-flag-uk-red" strokeWidth="1.6" />
      <path d="M12 0v16M0 8h24" className="stroke-flag-white" strokeWidth="5" />
      <path d="M12 0v16M0 8h24" className="stroke-flag-uk-red" strokeWidth="2.6" />
    </svg>
  )
}

export function LanguageSwitcher() {
  const { locale, setLocale, t } = useI18n()

  return (
    <div
      role="group"
      aria-label={t('common.labels.language')}
      className="flex h-9 items-center gap-0.5 rounded-pill bg-bg-raised p-0.5"
    >
      {supportedLocales.map((availableLocale) => {
        const selected = locale === availableLocale
        const name = translate(availableLocale, 'common.labels.languageName')
        return (
          <button
            key={availableLocale}
            type="button"
            lang={availableLocale}
            aria-pressed={selected}
            aria-label={name}
            title={name}
            onClick={() => setLocale(availableLocale)}
            className={cn(
              'focus-ring motion-standard flex h-8 w-8 items-center justify-center rounded-pill',
              selected
                ? 'bg-surface shadow-1'
                : 'opacity-70 hover:opacity-100',
            )}
          >
            <Flag locale={availableLocale} />
          </button>
        )
      })}
    </div>
  )
}
