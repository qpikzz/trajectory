export interface AppLocation {
  pathname: string
  search: string
  hash: string
}

export function normalizePath(pathname: string): string {
  if (!pathname) {
    return '/'
  }
  const trimmed = pathname.replace(/\/+$/, '')
  return trimmed || '/'
}

export function toLocation(path: string): AppLocation {
  const url = new URL(path, 'http://localhost')
  return {
    pathname: normalizePath(url.pathname),
    search: url.search,
    hash: url.hash,
  }
}

export function readLocation(): AppLocation {
  return {
    pathname: normalizePath(window.location.pathname),
    search: window.location.search,
    hash: window.location.hash,
  }
}
