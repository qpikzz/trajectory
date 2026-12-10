import type { AppTab } from '../../app/tabs'
import { useI18n } from '../../i18n/useI18n'
import { Icon } from '../ui/Icon'
import { LanguageSwitcher } from '../ui/LanguageSwitcher'
import { ThemeToggle } from '../ui/ThemeToggle'
import { TabBar } from './TabBar'

export interface AppHeaderProps {
  tabs: AppTab[]
  activePath: string | null
  onActivate: (path: string) => void
  onClose: (path: string) => void
  onOpenMenu: () => void
}

export function AppHeader({
  tabs,
  activePath,
  onActivate,
  onClose,
  onOpenMenu,
}: AppHeaderProps) {
  const { t } = useI18n()

  return (
    <header className="flex min-h-14 items-end border-b border-border-subtle bg-bg-base">
      <button
        type="button"
        aria-label={t('app.nav.openMenu')}
        title={t('app.nav.openMenu')}
        onClick={onOpenMenu}
        className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center self-center text-ink-2 hover:text-ink md:hidden"
      >
        <Icon name="menu" size={20} />
      </button>
      <TabBar
        tabs={tabs}
        activePath={activePath}
        onActivate={onActivate}
        onClose={onClose}
      />
      <div className="flex shrink-0 items-center gap-2 self-center ps-2 pe-3 md:pe-8">
        <div className="hidden sm:block">
          <ThemeToggle />
        </div>
        <LanguageSwitcher />
      </div>
    </header>
  )
}
