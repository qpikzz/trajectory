export type UserRole = 'user' | 'admin'

export type UserPlan = 'free' | 'plus' | 'pro'

export interface AuthUser {
  id: string
  username: string
  displayName: string
  role: UserRole
  plan: UserPlan
  onboardingCompleted: boolean
}

export type AuthStatus = 'loading' | 'anonymous' | 'authenticated'

export interface AuthSnapshot {
  status: AuthStatus
  user: AuthUser | null
}
