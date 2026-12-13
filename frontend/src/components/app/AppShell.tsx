import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useTabs } from '../../app/useTabs'
import { useI18n } from '../../i18n/useI18n'
import { useRouter } from '../../router/useRouter'
import { normalizePath } from '../../router/location'
import { noteIdFromPath } from '../../pages/app/note-path'
import { NotePage } from '../../pages/app/NotePage'
import { GuideExperience } from '../../pages/guide/GuideExperience'
import { notifyGuideEvidence } from '../../pages/guide/guide-api'
import { useToast } from '../ui/useToast'
import { AppHeader } from './AppHeader'
import { MobileNavDrawer } from './MobileNavDrawer'
import { ResizableSidebar } from './ResizableSidebar'
import { SearchDialog } from './SearchDialog'
import { Sidebar } from './Sidebar'

interface AppShellProps {
  children: ReactNode | ((actions: {
    openTab: (path: string) => boolean
    refreshNotes: () => void
    storageRevision: number
  }) => ReactNode)
}

export function AppShell({ children }: AppShellProps) {
  const { t } = useI18n()
  const { location, navigate } = useRouter()
  const pathname = normalizePath(location.pathname)
  const tabs = useTabs(pathname)
  const { showToast } = useToast()
  const [dirtyNotes, setDirtyNotes] = useState<Set<string>>(() => new Set())
  const [notesRevision, setNotesRevision] = useState(0)
  const [storageRevision, setStorageRevision] = useState(0)
  const [noteTitles, setNoteTitles] = useState<Record<string, string>>({})
  const reportTitle = useCallback((id: string, title: string) => {
    setNoteTitles((previous) => previous[id] === title ? previous : { ...previous, [id]: title })
    setStorageRevision((value) => value + 1)
  }, [])
  const [mobileOpen, setMobileOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)

  useEffect(() => {
    const desktopNav = window.matchMedia('(width >= 48rem)')
    const syncNavigation = () => {
      if (desktopNav.matches) setMobileOpen(false)
    }
    syncNavigation()
    desktopNav.addEventListener('change', syncNavigation)
    return () => {
      desktopNav.removeEventListener('change', syncNavigation)
    }
  }, [])

  const refreshNotes = (update?: { noteId: string; title: string }) => {
    notifyGuideEvidence()
    if (update) {
      setNoteTitles((previous) =>
        previous[update.noteId] === update.title
          ? previous
          : { ...previous, [update.noteId]: update.title })
    }
    setNotesRevision((value) => value + 1)
    setStorageRevision((value) => value + 1)
  }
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

  const openSearch = useCallback(() => {
    setMobileOpen(false)
    setSearchOpen(true)
  }, [])

  const closeSearch = useCallback(() => {
    setSearchOpen(false)
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        openSearch()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [openSearch])

  return (
    <div data-guide-shell className="safe-viewport relative min-h-dvh bg-bg-base text-ink">
      <a
        href="#main-content"
        className="focus-ring sr-only rounded-sm bg-surface px-4 py-2 type-button focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10"
      >
        {t('app.shell.skipToContent')}
      </a>

      <div className="safe-viewport-height flex">
        <ResizableSidebar
          activePath={pathname}
          onNavigate={handleNavigate}
          onOpenSearch={openSearch}
          onStorageChange={refreshNotes}
          storageRevision={storageRevision}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <AppHeader
            tabs={tabs.tabs.map((tab) => {
              const id = noteIdFromPath(tab.path)
              return id ? { ...tab, title: noteTitles[id] } : tab
            })}
            activePath={tabs.activeTab?.path ?? null}
            onActivate={tabs.activateTab}
            onClose={closeTab}
            onOpenMenu={() => setMobileOpen(true)}
          />

          <main
            id="main-content"
            tabIndex={-1}
            className="min-w-0 flex-1 px-5 py-6 md:px-6 md:py-8 lg:px-8"
          >
            <div className="mx-auto max-w-dashboard">
              <GuideExperience pathname={pathname} onNavigate={handleNavigate} />
              <div data-guide-section={pathname === '/settings' ? undefined : pathname}>
                {typeof children === 'function'
                  ? children({ openTab: tabs.openTab, refreshNotes, storageRevision })
                  : children}
              </div>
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
          onOpenSearch={openSearch}
          onStorageChange={refreshNotes}
          storageRevision={storageRevision}
        />
      </MobileNavDrawer>

      <SearchDialog
        open={searchOpen}
        onClose={closeSearch}
        onNavigate={handleNavigate}
      />
    </div>
  )
}
