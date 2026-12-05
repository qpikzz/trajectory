import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '../i18n/useI18n'
import { useRouter } from '../router/useRouter'
import { useToast } from '../components/ui/useToast'
import {
  MAX_TABS,
  clearStoredTabs,
  createTab,
  getShellRoute,
  readStoredTabs,
  writeStoredTabs,
  type AppTab,
} from './tabs'

export interface TabsController {
  tabs: AppTab[]
  activeTab: AppTab | null
  canOpenTab: (path: string) => boolean
  openTab: (path: string) => boolean
  activateTab: (path: string) => void
  closeTab: (path: string) => void
  clearTabs: () => void
}

export function useTabs(pathname: string): TabsController {
  const { navigate } = useRouter()
  const { showToast } = useToast()
  const { t } = useI18n()

  const currentRoute = useMemo(() => getShellRoute(pathname), [pathname])

  const [tabs, setTabs] = useState<AppTab[]>(() => {
    const stored = readStoredTabs()
    if (!currentRoute) {
      return stored
    }

    const existing = stored.find((tab) => tab.path === pathname)
    if (existing) {
      return stored.map((tab) =>
        tab.path === pathname ? { ...tab, lastActiveAt: Date.now() } : tab,
      )
    }

    if (stored.length < MAX_TABS) {
      return [...stored, createTab(currentRoute, pathname)]
    }

    return stored
  })

  const tabsRef = useRef(tabs)

  const previousPath = useRef(pathname)

  const showLimitReached = useCallback(() => {
    showToast(t('app.tabs.limit_reached'), { variant: 'warning' })
  }, [showToast, t])

  useEffect(() => {
    tabsRef.current = tabs
  }, [tabs])

  useEffect(() => {
    writeStoredTabs(tabs)
  }, [tabs])

  useEffect(() => {
    if (!currentRoute) {
      return
    }

    const existing = tabsRef.current.find((tab) => tab.path === pathname)
    if (existing) {
      if (previousPath.current !== pathname) {
        previousPath.current = pathname
        setTabs((previous) =>
          previous.map((tab) =>
            tab.path === pathname ? { ...tab, lastActiveAt: Date.now() } : tab,
          ),
        )
      }
      return
    }

    if (tabsRef.current.length >= MAX_TABS) {
      showLimitReached()
      const fallback = [...tabsRef.current].sort(
        (first, second) => second.lastActiveAt - first.lastActiveAt,
      )[0]
      if (fallback && fallback.path !== pathname) {
        navigate(fallback.path, { replace: true })
      }
      return
    }

    previousPath.current = pathname
    setTabs((previous) => {
      if (previous.some((tab) => tab.path === pathname)) {
        return previous
      }
      return [...previous, createTab(currentRoute, pathname)]
    })
  }, [currentRoute, navigate, pathname, showLimitReached])

  const canOpenTab = useCallback((path: string) => {
    const route = getShellRoute(path)
    if (!route) {
      return false
    }
    return (
      tabsRef.current.some((tab) => tab.path === path) ||
      tabsRef.current.length < MAX_TABS
    )
  }, [])

  const openTab = useCallback(
    (path: string) => {
      if (!canOpenTab(path)) {
        showLimitReached()
        return false
      }
      navigate(path)
      return true
    },
    [canOpenTab, navigate, showLimitReached],
  )

  const activateTab = useCallback(
    (path: string) => {
      if (path === pathname) {
        return
      }
      if (tabsRef.current.some((tab) => tab.path === path)) {
        navigate(path)
      }
    },
    [navigate, pathname],
  )

  const closeTab = useCallback(
    (path: string) => {
      const current = tabsRef.current
      const index = current.findIndex((tab) => tab.path === path)
      if (index < 0) {
        return
      }

      const remaining = current.filter((tab) => tab.path !== path)
      setTabs(remaining)

      if (path === pathname) {
        const fallback = remaining[Math.min(index, remaining.length - 1)]
        navigate(fallback ? fallback.path : '/', { replace: true })
      }
    },
    [navigate, pathname],
  )

  const clearTabs = useCallback(() => {
    setTabs([])
    clearStoredTabs()
  }, [])

  return {
    tabs,
    activeTab: tabs.find((tab) => tab.path === pathname) ?? null,
    canOpenTab,
    openTab,
    activateTab,
    closeTab,
    clearTabs,
  }
}
