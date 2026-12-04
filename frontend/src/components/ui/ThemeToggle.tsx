import { useI18n } from '../../i18n/useI18n'
import { themeModes, useTheme } from '../../theme'
import { Chip } from './Chip'

export function ThemeToggle() {
  const { t } = useI18n()
  const { mode, setMode } = useTheme()

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="type-caption text-ink-muted">
        {t('common.labels.theme')}
      </legend>
      <div className="flex flex-wrap gap-2">
        {themeModes.map((themeMode) => (
          <Chip
            key={themeMode}
            selected={mode === themeMode}
            onClick={() => setMode(themeMode)}
          >
            {t(`common.labels.${themeMode}`)}
          </Chip>
        ))}
      </div>
    </fieldset>
  )
}
