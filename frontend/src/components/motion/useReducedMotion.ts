import { useSyncExternalStore } from 'react'

const query = '(prefers-reduced-motion: reduce)'

function subscribe(onChange: () => void) {
  const preference = window.matchMedia?.(query)
  preference?.addEventListener('change', onChange)
  return () => preference?.removeEventListener('change', onChange)
}

const preferred = () => window.matchMedia?.(query).matches ?? true
const serverPreference = () => true

export function useReducedMotion() {
  return useSyncExternalStore(subscribe, preferred, serverPreference)
}
