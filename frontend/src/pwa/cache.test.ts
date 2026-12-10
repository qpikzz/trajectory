import { describe, expect, it } from 'vitest'
import {
  OFFLINE_FALLBACK_URL,
  PRECACHE_GLOB_PATTERNS,
  PWA_CACHE_ID,
  isOfflineFallbackNavigation,
  isStaticPrecache,
} from './cache'

function navigation(pathname: string, overrides: { sameOrigin?: boolean; mode?: string } = {}) {
  return isOfflineFallbackNavigation({
    sameOrigin: overrides.sameOrigin ?? true,
    request: { mode: overrides.mode ?? 'navigate' },
    url: { pathname },
  })
}

describe('service worker serialisation', () => {
  it('runs standalone, the way Workbox copies it into sw.js', () => {
    const standalone = new Function(`return (${isOfflineFallbackNavigation.toString()})`)()
    expect(standalone({ sameOrigin: true, request: { mode: 'navigate' }, url: { pathname: '/plan' } })).toBe(true)
    expect(standalone({ sameOrigin: true, request: { mode: 'navigate' }, url: { pathname: '/api/v1/x' } })).toBe(false)
  })
})

describe('offline fallback policy', () => {
  it('serves the offline page for app navigations', () => {
    for (const path of ['/', '/chat', '/notes/42', '/plan', '/settings/privacy']) {
      expect(navigation(path)).toBe(true)
    }
  })

  it('never falls back for API, uploads or brand assets', () => {
    for (const path of [
      '/api/v1/auth/me',
      '/api/v1/notes/42',
      '/api/v1/chats/7/messages',
      '/assets/app-abc123.js',
      '/avatars/user-1.png',
      '/brand/pwa-512.png',
    ]) {
      expect(navigation(path)).toBe(false)
    }
  })

  it('ignores cross-origin and non-navigation requests', () => {
    expect(navigation('/chat', { sameOrigin: false })).toBe(false)
    expect(navigation('/chat', { mode: 'cors' })).toBe(false)
    expect(navigation('/chat', { mode: 'no-cors' })).toBe(false)
  })

  it('precaches only build assets and the offline shell', () => {
    expect(PRECACHE_GLOB_PATTERNS).toEqual([
      'offline.html',
      'assets/*.{js,css,woff2,svg,png}',
    ])
    expect(PRECACHE_GLOB_PATTERNS.some((pattern) => pattern === 'index.html')).toBe(false)
    expect(OFFLINE_FALLBACK_URL).toBe('/offline.html')
  })

  it('recognises only the versioned static precache on logout', () => {
    expect(isStaticPrecache(`${PWA_CACHE_ID}-precache-v2-http://localhost/`)).toBe(true)
    expect(isStaticPrecache(PWA_CACHE_ID)).toBe(false)
    expect(isStaticPrecache('workbox-runtime-http://localhost/')).toBe(false)
    expect(isStaticPrecache('legacy-cache')).toBe(false)
  })
})
