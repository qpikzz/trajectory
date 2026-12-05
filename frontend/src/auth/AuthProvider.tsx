import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { AuthContext } from './auth-context'
import type { AuthSnapshot, AuthUser } from './types'

interface AuthProviderProps {
  children: ReactNode
  initialState?: AuthSnapshot
}

const anonymousState: AuthSnapshot = { status: 'anonymous', user: null }

export function AuthProvider({ children, initialState }: AuthProviderProps) {
  const [state, setState] = useState<AuthSnapshot>(
    () => initialState ?? anonymousState,
  )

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
