import { createContext } from 'react'

export type ToastVariant = 'info' | 'success' | 'warning' | 'error'

export interface ToastOptions {
  variant?: ToastVariant
  duration?: number
  assertive?: boolean
}

export interface ToastItem {
  id: number
  message: string
  variant: ToastVariant
  assertive: boolean
}

export interface ToastContextValue {
  showToast: (message: string, options?: ToastOptions) => void
  dismissToast: (id: number) => void
}

export const ToastContext = createContext<ToastContextValue | null>(null)
