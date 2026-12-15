import { createContext } from 'react'
import type { AuthSnapshot, AuthUser } from './types'

export interface AuthContextValue extends AuthSnapshot {
  signIn: (user: AuthUser) => void
  signOut: () => void
  updatePlan: (userId: string, plan: AuthUser['plan']) => void
  updateDisplayName: (userId: string, displayName: string) => void
  updateUsername: (userId: string, username: string) => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)
