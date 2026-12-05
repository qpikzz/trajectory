import { useId } from 'react'
import { supportedLocales, translate, type Locale } from '../../i18n/catalog'
import { useI18n } from '../../i18n/useI18n'
import { Icon } from './Icon'

export function LanguageSwitcher() {
  const { locale, setLocale, t } = useI18n()
  const selectId = useId()

  return (
    <div className="relative inline-flex">
      <label htmlFor={selectId} className="sr-only">
        {t('common.labels.language')}
      </label>
      <Icon
        name="globe"
        size={20}
        className="pointer-events-none absolute start-2 top-1/2 -translate-y-1/2 text-teal-500"
      />
      <select
        id={selectId}
        value={locale}
        onChange={(event) => setLocale(event.target.value as Locale)}
        className="focus-ring min-h-11 rounded-sm border border-border bg-surface ps-9 pe-2 type-body-sm text-ink"
      >
        {supportedLocales.map((availableLocale) => (
          <option key={availableLocale} value={availableLocale} lang={availableLocale}>
            {translate(availableLocale, 'common.labels.languageName')}
          </option>
        ))}
      </select>
    </div>
  )
}
