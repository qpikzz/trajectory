import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { getSessionUser } from './api'
import { AuthContext } from './auth-context'
import type { AuthSnapshot, AuthUser } from './types'

interface AuthProviderProps {
  children: ReactNode
  initialState?: AuthSnapshot
}

const anonymousState: AuthSnapshot = { status: 'anonymous', user: null }

export function AuthProvider({ children, initialState }: AuthProviderProps) {
  const [state, setState] = useState<AuthSnapshot>(
    () => initialState ?? { status: 'loading', user: null },
  )

  useEffect(() => {
    if (initialState) return
    const request = new AbortController()
    void getSessionUser(request.signal)
      .then((user) => {
        if (request.signal.aborted) return
        setState((current) => current.status === 'loading'
          ? { status: 'authenticated', user }
          : current)
      })
      .catch(() => {
        if (request.signal.aborted) return
        setState((current) => current.status === 'loading' ? anonymousState : current)
      })
    return () => request.abort()
  }, [initialState])

  const signIn = useCallback((user: AuthUser) => {
    setState({ status: 'authenticated', user })
  }, [])

  const signOut = useCallback(() => {
    setState(anonymousState)
  }, [])

  const value = useMemo(
    () => ({ ...state, signIn, signOut }),
    [state, signIn, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
