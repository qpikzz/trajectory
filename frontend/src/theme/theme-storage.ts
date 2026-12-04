export const THEME_STORAGE_KEY = 'trajectory.theme'

export const themeModes = ['light', 'dark', 'system'] as const

export type ThemeMode = (typeof themeModes)[number]

export function isThemeMode(value: string | null | undefined): value is ThemeMode {
  return value !== null && value !== undefined && themeModes.includes(value as ThemeMode)
}

export function getStoredTheme(): ThemeMode {
  if (typeof window === 'undefined') {
    return 'system'
  }

  const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
  return isThemeMode(stored) ? stored : 'system'
}

function syncMetaThemeColor() {
  const meta = document.querySelector('meta[name="theme-color"]')
  if (!meta) {
    return
  }

  const background = getComputedStyle(document.documentElement)
    .getPropertyValue('--bg-base')
    .trim()

  if (background) {
    meta.setAttribute('content', background)
  }
}

export function applyTheme(mode: ThemeMode) {
  const root = document.documentElement
  root.dataset.theme = mode
  root.style.colorScheme = mode === 'system' ? 'light dark' : mode
  syncMetaThemeColor()
}

export function initializeTheme() {
  applyTheme(getStoredTheme())
}
