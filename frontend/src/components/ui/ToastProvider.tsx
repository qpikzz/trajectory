import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Toast } from './Toast'
import {
  ToastContext,
  type ToastItem,
  type ToastOptions,
} from './toast-context'

const DEFAULT_DURATION = 5000

interface ToastProviderProps {
  children: ReactNode
}

export function ToastProvider({ children }: ToastProviderProps) {
  const [items, setItems] = useState<ToastItem[]>([])
  const nextId = useRef(0)
  const timers = useRef(new Map<number, number>())

  const dismissToast = useCallback((id: number) => {
    const timer = timers.current.get(id)
    if (timer !== undefined) {
      window.clearTimeout(timer)
      timers.current.delete(id)
    }
    setItems((current) => current.filter((item) => item.id !== id))
  }, [])

  const showToast = useCallback(
    (message: string, options: ToastOptions = {}) => {
      const id = ++nextId.current
      const item: ToastItem = {
        id,
        message,
        variant: options.variant ?? 'info',
        assertive: options.assertive ?? options.variant === 'error',
      }

      setItems((current) => [...current, item])

      const timer = window.setTimeout(
        () => dismissToast(id),
        options.duration ?? DEFAULT_DURATION,
      )
      timers.current.set(id, timer)
    },
    [dismissToast],
  )

  useEffect(() => {
    const activeTimers = timers.current
    return () => {
      activeTimers.forEach((timer) => window.clearTimeout(timer))
      activeTimers.clear()
    }
  }, [])

  const value = useMemo(
    () => ({ showToast, dismissToast }),
    [showToast, dismissToast],
  )

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col gap-3 md:inset-x-auto md:right-6 md:bottom-6 md:w-96">
        {items.map((item) => (
          <div key={item.id} className="pointer-events-auto">
            <Toast item={item} onDismiss={dismissToast} />
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
