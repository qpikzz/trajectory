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

  const updateDisplayName = useCallback((userId: string, displayName: string) => {
    setState((current) => current.user?.id === userId && current.user.displayName !== displayName
      ? { ...current, user: { ...current.user, displayName } }
      : current)
  }, [])

  const updatePlan = useCallback((userId: string, plan: AuthUser['plan']) => {
    setState((current) => current.user?.id === userId && current.user.plan !== plan
      ? { ...current, user: { ...current.user, plan } }
      : current)
  }, [])

  const updateUsername = useCallback((userId: string, username: string) => {
    setState((current) => current.user?.id === userId && current.user.username !== username
      ? { ...current, user: { ...current.user, username } }
      : current)
  }, [])

  const value = useMemo(
    () => ({ ...state, signIn, signOut, updatePlan, updateDisplayName, updateUsername }),
    [state, signIn, signOut, updatePlan, updateDisplayName, updateUsername],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
