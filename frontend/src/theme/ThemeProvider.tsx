import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { ThemeContext } from './theme-context'
import {
  THEME_STORAGE_KEY,
  applyTheme,
  getStoredTheme,
  isThemeMode,
  type ThemeMode,
} from './theme-storage'

interface ThemeProviderProps {
  children: ReactNode
  initialMode?: ThemeMode
}

export function ThemeProvider({ children, initialMode }: ThemeProviderProps) {
  const [mode, setModeState] = useState<ThemeMode>(
    () => initialMode ?? getStoredTheme(),
  )

  useEffect(() => {
    applyTheme(mode)
    window.localStorage.setItem(THEME_STORAGE_KEY, mode)
  }, [mode])

  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const listener = () => {
      if (mode === 'system') {
        applyTheme(mode)
      }
    }
    query.addEventListener('change', listener)
    return () => query.removeEventListener('change', listener)
  }, [mode])

  const setMode = useCallback((nextMode: ThemeMode) => {
    if (isThemeMode(nextMode)) {
      setModeState(nextMode)
    }
  }, [])

  const value = useMemo(() => ({ mode, setMode }), [mode, setMode])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
