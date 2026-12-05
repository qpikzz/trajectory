import { useId } from 'react'
import { supportedLocales, type Locale } from '../../i18n/catalog'
import { useI18n } from '../../i18n/useI18n'

function getLanguageName(locale: Locale, target: Locale): string {
  try {
    const display = new Intl.DisplayNames([locale], { type: 'language' })
    return display.of(target) ?? target
  } catch {
    return target
  }
}

export function LanguageSwitcher() {
  const { locale, setLocale, t } = useI18n()
  const selectId = useId()

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={selectId} className="type-caption text-ink-muted">
        {t('common.labels.language')}
      </label>
      <select
        id={selectId}
        value={locale}
        onChange={(event) => setLocale(event.target.value as Locale)}
        className="focus-ring min-h-11 w-full rounded-sm border border-border bg-surface px-3 type-body-sm text-ink"
      >
        {supportedLocales.map((availableLocale) => (
          <option key={availableLocale} value={availableLocale}>
            {getLanguageName(locale, availableLocale)}
          </option>
        ))}
      </select>
    </div>
  )
}
