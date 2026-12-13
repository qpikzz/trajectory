import { useEffect, useState } from 'react'

export function useChallengeExpiry(expiresAt: number): boolean {
  const [firedFor, setFiredFor] = useState<number | null>(
    () => Date.now() >= expiresAt ? expiresAt : null,
  )

  useEffect(() => {
    if (Date.now() >= expiresAt) return
    const timeout = window.setTimeout(
      () => setFiredFor(expiresAt),
      Math.max(0, expiresAt - Date.now()),
    )
    return () => window.clearTimeout(timeout)
  }, [expiresAt])

  return firedFor === expiresAt
}
