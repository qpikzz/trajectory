import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useTabs } from '../../app/useTabs'
import { getTabDomId } from '../../app/tabs'
import { useI18n } from '../../i18n/useI18n'
import { useRouter } from '../../router/useRouter'
import { normalizePath } from '../../router/location'
import { Icon } from '../ui/Icon'
import { LanguageSwitcher } from '../ui/LanguageSwitcher'
import { MobileNavDrawer } from './MobileNavDrawer'
import { Sidebar } from './Sidebar'
import { TabBar } from './TabBar'

export const NAV_COLLAPSED_STORAGE_KEY = 'trajectory.nav-collapsed'

interface AppShellProps {
  children: ReactNode
}

function readCollapsedPreference(): boolean {
  if (typeof window === 'undefined') {
    return false
  }

  try {
    return window.localStorage.getItem(NAV_COLLAPSED_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

export function AppShell({ children }: AppShellProps) {
  const { t } = useI18n()
  const { location, navigate } = useRouter()
  const pathname = normalizePath(location.pathname)
  const tabs = useTabs(pathname)
  const [collapsed, setCollapsed] = useState(readCollapsedPreference)
  const [mobileOpen, setMobileOpen] = useState(false)

  useEffect(() => {
    try {
      window.localStorage.setItem(
        NAV_COLLAPSED_STORAGE_KEY,
        collapsed ? '1' : '0',
      )
    } catch {
      return
    }
  }, [collapsed])

  const handleNavigate = useCallback(
    (path: string) => {
      const routePath = normalizePath(path.split('?')[0])
      if (!tabs.canOpenTab(routePath)) {
        tabs.openTab(routePath)
        return false
      }
      navigate(path)
      return true
    },
    [navigate, tabs],
  )

  const closeMobileAfterNavigate = useCallback(() => {
    setMobileOpen(false)
    window.setTimeout(() => {
      document.getElementById('main-content')?.focus()
    }, 0)
  }, [])

  const closeMobile = useCallback(() => {
    setMobileOpen(false)
  }, [])

  return (
    <div className="min-h-screen bg-bg-base text-ink">
      <a
        href="#main-content"
        className="focus-ring sr-only rounded-sm bg-surface px-4 py-2 type-button focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10"
      >
        {t('app.shell.skipToContent')}
      </a>

      <div className="flex min-h-screen">
        <div className="hidden md:block">
          <Sidebar
            activePath={pathname}
            collapsed={collapsed}
            showCollapseToggle
            onToggleCollapsed={() => setCollapsed((value) => !value)}
            onNavigate={handleNavigate}
          />
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-14 items-end border-b border-border-subtle bg-bg-base">
            <button
              type="button"
              aria-label={t('app.nav.openMenu')}
              title={t('app.nav.openMenu')}
              onClick={() => setMobileOpen(true)}
              className="focus-ring flex h-10 w-10 shrink-0 items-center justify-center self-center text-ink-2 hover:text-ink md:hidden"
            >
              <Icon name="menu" size={20} />
            </button>
            <TabBar
              tabs={tabs.tabs}
              activePath={tabs.activeTab?.path ?? null}
              onActivate={tabs.activateTab}
              onClose={tabs.closeTab}
            />
            <div className="shrink-0 self-center ps-2 pe-4 md:pe-8">
              <LanguageSwitcher />
            </div>
          </div>

          <main
            id="main-content"
            role="tabpanel"
            aria-labelledby={
              tabs.activeTab ? getTabDomId(tabs.activeTab.routeKey) : undefined
            }
            aria-label={
              tabs.activeTab ? undefined : t('app.shell.content')
            }
            tabIndex={-1}
            className="min-w-0 flex-1 p-4 md:p-8"
          >
            <div className="mx-auto max-w-dashboard">{children}</div>
          </main>
        </div>
      </div>

      <MobileNavDrawer
        open={mobileOpen}
        onClose={closeMobile}
      >
        <Sidebar
          activePath={pathname}
          onNavigate={handleNavigate}
          onAfterNavigate={closeMobileAfterNavigate}
        />
      </MobileNavDrawer>
    </div>
  )
}
