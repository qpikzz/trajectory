import { matchRoute, type RouteDefinition } from './route-policy'
import { normalizePath } from '../router/location'

export const TABS_STORAGE_KEY = 'trajectory.tabs'
export const MAX_TABS = 12

export interface AppTab {
  routeKey: string
  path: string
  labelKey: string
  title?: string
  lastActiveAt: number
}

export function getTabDomId(routeKey: string): string {
  return `app-tab-${routeKey}`
}

interface StoredTab {
  routeKey?: unknown
  path?: unknown
  labelKey?: unknown
  lastActiveAt?: unknown
}

export function getShellRoute(pathname: string): RouteDefinition | null {
  const route = matchRoute(pathname)
  if (route?.id === 'plans') return route
  if (!route || route.access !== 'auth' || route.id === 'onboarding') {
    return null
  }
  return route
}

export function createTab(route: RouteDefinition, pathname: string): AppTab {
  const path = normalizePath(pathname)
  return {
    routeKey: route.id === 'notes' && path !== route.path ? `note-${path.split('/').at(-1)}` : route.id,
    path,
    labelKey: route.labelKey,
    lastActiveAt: Date.now(),
  }
}

export function readStoredTabs(): AppTab[] {
  if (typeof window === 'undefined') {
    return []
  }

  try {
    const raw = window.sessionStorage.getItem(TABS_STORAGE_KEY)
    if (!raw) {
      return []
    }

    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return []
    }

    const tabs: AppTab[] = []
    const seen = new Set<string>()

    for (const item of parsed as StoredTab[]) {
      if (
        typeof item?.routeKey !== 'string' ||
        typeof item.path !== 'string' ||
        typeof item.lastActiveAt !== 'number' ||
        !Number.isFinite(item.lastActiveAt)
      ) {
        continue
      }

      const route = getShellRoute(item.path)
      const normalizedPath = normalizePath(item.path)
      if (!route || seen.has(normalizedPath)) {
        continue
      }
      const tab = createTab(route, normalizedPath)
      if (tab.routeKey !== item.routeKey) continue

      seen.add(normalizedPath)
      tabs.push({
        ...tab,
        lastActiveAt: item.lastActiveAt,
      })

      if (tabs.length === MAX_TABS) {
        break
      }
    }

    return tabs
  } catch {
    return []
  }
}

export function writeStoredTabs(tabs: AppTab[]): void {
  if (typeof window === 'undefined') {
    return
  }

  try {
    window.sessionStorage.setItem(
      TABS_STORAGE_KEY,
      JSON.stringify(
        tabs.map(({ routeKey, path, labelKey, lastActiveAt }) => ({
          routeKey,
          path,
          labelKey,
          lastActiveAt,
        })),
      ),
    )
  } catch {
    return
  }
}

export function clearStoredTabs(): void {
  if (typeof window === 'undefined') {
    return
  }

  try {
    window.sessionStorage.removeItem(TABS_STORAGE_KEY)
  } catch {
    return
  }
}
