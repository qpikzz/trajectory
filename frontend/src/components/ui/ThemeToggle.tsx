import { useEffect, useState } from 'react'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { useTheme } from '../../theme'
import { Icon } from './Icon'

const options = [
  { mode: 'light', icon: 'sun', label: 'common.labels.light' },
  { mode: 'dark', icon: 'moon', label: 'common.labels.dark' },
] as const

export function ThemeToggle() {
  const { t } = useI18n()
  const { mode, setMode } = useTheme()
  const [systemDark, setSystemDark] = useState(false)

  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => setSystemDark(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  const activeMode = mode === 'system' ? (systemDark ? 'dark' : 'light') : mode

  return (
    <div
      role="group"
      aria-label={t('common.labels.theme')}
      className="flex h-9 items-center gap-0.5 rounded-pill bg-bg-raised p-0.5"
    >
      {options.map((option) => {
        const selected = activeMode === option.mode
        return (
          <button
            key={option.mode}
            type="button"
            aria-pressed={selected}
            aria-label={t(option.label)}
            title={t(option.label)}
            onClick={() => setMode(option.mode)}
            className={cn(
              'focus-ring motion-standard flex h-8 w-8 items-center justify-center rounded-pill',
              selected
                ? 'bg-surface text-teal-500 shadow-1'
                : 'text-ink-muted hover:text-ink',
            )}
          >
            <Icon name={option.icon} size={20} />
          </button>
        )
      })}
    </div>
  )
}
