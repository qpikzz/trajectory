import { createContext } from 'react'
import type { AppLocation } from './location'

export interface NavigateOptions {
  replace?: boolean
}

export interface RouterContextValue {
  location: AppLocation
  navigate: (to: string, options?: NavigateOptions) => void
}

export const RouterContext = createContext<RouterContextValue | null>(null)
