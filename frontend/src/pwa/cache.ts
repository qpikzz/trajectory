export const PWA_CACHE_ID = 'trajectory-static'

export const OFFLINE_FALLBACK_URL = '/offline.html'

/** Build output that may be precached: no HTML shell with authenticated data. */
export const PRECACHE_GLOB_PATTERNS = [
  'offline.html',
  'assets/*.{js,css,woff2,svg,png}',
]

export function isStaticPrecache(name: string): boolean {
  return name.startsWith(`${PWA_CACHE_ID}-precache-`)
}

/**
 * Navigation requests that may fall back to the offline page. API, uploads and
 * brand assets are excluded so no authenticated response is ever served from
 * the Service Worker.
 *
 * Workbox copies this function into sw.js as plain text, so it must not
 * reference any import or outer constant: keep the regular expression inline.
 */
export function isOfflineFallbackNavigation({
  sameOrigin,
  request,
  url,
}: {
  sameOrigin: boolean
  request: { mode: string }
  url: { pathname: string }
}): boolean {
  return (
    sameOrigin &&
    request.mode === 'navigate' &&
    !/^\/(?:api|assets|brand|avatars)(?:\/|$)/i.test(url.pathname)
  )
}
