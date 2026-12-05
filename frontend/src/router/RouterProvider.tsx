import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { readLocation, toLocation, type AppLocation } from './location'
import { RouterContext, type NavigateOptions } from './router-context'

interface RouterProviderProps {
  children: ReactNode
  initialPath?: string
}

export function RouterProvider({ children, initialPath }: RouterProviderProps) {
  const [location, setLocation] = useState<AppLocation>(() =>
    initialPath ? toLocation(initialPath) : readLocation(),
  )

  useEffect(() => {
    const handlePopState = () => setLocation(readLocation())
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const navigate = useCallback((to: string, options?: NavigateOptions) => {
    const target = to.startsWith('/') ? to : `/${to}`
    if (options?.replace) {
      window.history.replaceState(null, '', target)
    } else {
      window.history.pushState(null, '', target)
    }
    setLocation(readLocation())
  }, [])

  const value = useMemo(
    () => ({ location, navigate }),
    [location, navigate],
  )

  return (
    <RouterContext.Provider value={value}>{children}</RouterContext.Provider>
  )
}
