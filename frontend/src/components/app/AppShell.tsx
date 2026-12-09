import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useTabs } from '../../app/useTabs'
import { getTabDomId } from '../../app/tabs'
import { useI18n } from '../../i18n/useI18n'
import { useRouter } from '../../router/useRouter'
import { normalizePath } from '../../router/location'
import { noteIdFromPath } from '../../pages/app/note-path'
import { NotePage } from '../../pages/app/NotePage'
import { Icon } from '../ui/Icon'
import { LanguageSwitcher } from '../ui/LanguageSwitcher'
import { useToast } from '../ui/useToast'
import { MobileNavDrawer } from './MobileNavDrawer'
import { Sidebar } from './Sidebar'
import { TabBar } from './TabBar'

export const NAV_COLLAPSED_STORAGE_KEY = 'trajectory.nav-collapsed'

interface AppShellProps {
  children: ReactNode | ((actions: { openTab: (path: string) => boolean; refreshNotes: () => void }) => ReactNode)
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
  const { showToast } = useToast()
  const [dirtyNotes, setDirtyNotes] = useState<Set<string>>(() => new Set())
  const [notesRevision, setNotesRevision] = useState(0)
  const [noteTitles, setNoteTitles] = useState<Record<string, string>>({})
  const reportTitle = useCallback((id: string, title: string) => {
    setNoteTitles((previous) => previous[id] === title ? previous : { ...previous, [id]: title })
  }, [])
  const [collapsed, setCollapsed] = useState(readCollapsedPreference)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [tablet, setTablet] = useState(false)

  useEffect(() => {
    const tabletWidth = window.matchMedia('(48rem <= width < 64rem)')
    const desktopNav = window.matchMedia('(width >= 48rem)')
    const syncNavigation = () => {
      setTablet(tabletWidth.matches)
      if (desktopNav.matches) setMobileOpen(false)
    }
    syncNavigation()
    tabletWidth.addEventListener('change', syncNavigation)
    desktopNav.addEventListener('change', syncNavigation)
    return () => {
      tabletWidth.removeEventListener('change', syncNavigation)
      desktopNav.removeEventListener('change', syncNavigation)
    }
  }, [])

  const refreshNotes = () => setNotesRevision((value) => value + 1)
  const onDirty = useCallback((id: string, dirty: boolean) => {
    setDirtyNotes((previous) => {
      if (previous.has(id) === dirty) return previous
      const next = new Set(previous)
      if (dirty) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])

  useEffect(() => {
    if (!dirtyNotes.size) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirtyNotes])

  const closeTab = (path: string) => {
    const id = noteIdFromPath(path)
    if (id && dirtyNotes.has(id)) {
      showToast(t('notes.waitToClose'), { variant: 'warning' })
      return
    }
    if (id) {
      setNoteTitles((previous) => {
        const next = { ...previous }
        delete next[id]
        return next
      })
    }
    tabs.closeTab(path)
  }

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
    <div className="safe-viewport relative min-h-dvh bg-bg-base text-ink">
      <a
        href="#main-content"
        className="focus-ring sr-only rounded-sm bg-surface px-4 py-2 type-button focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10"
      >
        {t('app.shell.skipToContent')}
      </a>

      <div className="safe-viewport-height flex">
        <div className="safe-sidebar hidden md:sticky md:z-10 md:block">
          <Sidebar
            activePath={pathname}
            collapsed={tablet || collapsed}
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
              className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center self-center text-ink-2 hover:text-ink md:hidden"
            >
              <Icon name="menu" size={20} />
            </button>
            <TabBar
              tabs={tabs.tabs.map((tab) => {
                const id = noteIdFromPath(tab.path)
                return id ? { ...tab, title: noteTitles[id] } : tab
              })}
              activePath={tabs.activeTab?.path ?? null}
              onActivate={tabs.activateTab}
              onClose={closeTab}
            />
            <div className="shrink-0 self-center ps-2 pe-4 md:pe-8">
              <LanguageSwitcher />
            </div>
          </div>

          <main className="min-w-0 flex-1 p-4 md:p-8">
            <div
              id="main-content"
              role="tabpanel"
              aria-labelledby={
                tabs.activeTab ? getTabDomId(tabs.activeTab.routeKey) : undefined
              }
              aria-label={
                tabs.activeTab ? undefined : t('app.shell.content')
              }
              tabIndex={-1}
              className="mx-auto max-w-dashboard"
            >
              {typeof children === 'function' ? children({ openTab: tabs.openTab, refreshNotes }) : children}
              {tabs.tabs.map((tab) => {
                const noteId = noteIdFromPath(tab.path)
                return noteId ? (
                  <div key={tab.path} hidden={tab.path !== pathname}>
                    <NotePage noteId={noteId} onDirty={onDirty} onTitle={reportTitle} revision={notesRevision} />
                  </div>
                ) : null
              })}
            </div>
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
