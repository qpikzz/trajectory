import { createContext } from 'react'
import type { AuthSnapshot, AuthUser } from './types'

export interface AuthContextValue extends AuthSnapshot {
  signIn: (user: AuthUser) => void
  signOut: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)
