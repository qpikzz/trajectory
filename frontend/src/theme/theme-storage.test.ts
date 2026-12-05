import { afterEach, describe, expect, it } from 'vitest'
import { initializeTheme, THEME_STORAGE_KEY } from './theme-storage'

afterEach(() => {
  delete document.documentElement.dataset.theme
  document.documentElement.style.removeProperty('color-scheme')
})

describe('initial theme', () => {
  it('lets the browser choose the system color scheme on the first visit', () => {
    initializeTheme()

    expect(document.documentElement).toHaveAttribute('data-theme', 'system')
    expect(document.documentElement.style.colorScheme).toBe('light dark')
  })

  it.each(['light', 'dark'])('preserves the manually selected %s theme on reload', (theme) => {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)

    initializeTheme()

    expect(document.documentElement).toHaveAttribute('data-theme', theme)
    expect(document.documentElement.style.colorScheme).toBe(theme)
  })
})
