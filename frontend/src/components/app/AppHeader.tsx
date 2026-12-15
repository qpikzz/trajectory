import { useEffect, useState } from 'react'
import type { AppTab } from '../../app/tabs'
import { useI18n } from '../../i18n/useI18n'
import { BrandLogo } from '../ui/BrandLogo'
import { Icon } from '../ui/Icon'
import { LanguageSwitcher } from '../ui/LanguageSwitcher'
import { ThemeToggle } from '../ui/ThemeToggle'
import { useDisclosure } from '../ui/useDisclosure'
import { TabBar } from './TabBar'

export interface AppHeaderProps {
  tabs: AppTab[]
  activePath: string | null
  onActivate: (path: string) => void
  onClose: (path: string) => void
  onOpenMenu: () => void
  onOpenSearch?: () => void
}

export function AppHeader({ tabs, activePath, onActivate, onClose, onOpenMenu, onOpenSearch }: AppHeaderProps) {
  const { t, locale } = useI18n()
  const settings = useDisclosure()
  const [today, setToday] = useState(() => new Date())
  useEffect(() => {
    const midnight = new Date(today)
    midnight.setHours(24, 0, 0, 0)
    const timer = window.setTimeout(() => setToday(new Date()), Math.max(0, midnight.getTime() - Date.now()))
    return () => window.clearTimeout(timer)
  }, [today])
  const date = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', weekday: 'short' }).format(today)
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
  return (
    <header className="studio-header">
      <div className="studio-header-line">
        <div className="studio-header-context">
          <button type="button" aria-label={t('app.nav.openMenu')} title={t('app.nav.openMenu')}
            onClick={onOpenMenu} className="studio-menu-button focus-ring">
            <Icon name="menu" size={20} />
          </button>
          <span className="studio-mobile-mark"><BrandLogo size="sm" showName={false} /></span>
          <span className="studio-workspace"><i aria-hidden="true" />{t('app.studio.workspace')}</span>
          <span className="studio-date">{date}</span>
        </div>
        <div className="studio-settings" ref={settings.root}>
          <button type="button" className="studio-settings-toggle focus-ring" {...settings.toggle}
            aria-label={t('app.sections.settings')}>
            <Icon name="settings" size={20} />
          </button>
          <div className="studio-tools" id={settings.id} data-open={settings.open}>
            {onOpenSearch ? <button type="button" className="studio-command focus-ring" onClick={onOpenSearch}
              aria-label={t('app.sidebar.search.label')} aria-haspopup="dialog">
              <Icon name="search" size={16} /><span>{t('app.sidebar.tabs.search')}</span>
              <kbd aria-hidden="true">{mac ? '⌘ K' : 'Ctrl K'}</kbd>
            </button> : null}
            <ThemeToggle /><LanguageSwitcher />
          </div>
        </div>
      </div>
      <TabBar tabs={tabs} activePath={activePath} onActivate={onActivate} onClose={onClose} />
    </header>
  )
}
