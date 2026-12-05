import { useEffect, useState } from 'react'

export function useRetryLimit() {
  const [deadline, setDeadline] = useState(0)
  const [now, setNow] = useState(Date.now)
  const remaining = Math.max(0, Math.ceil((deadline - now) / 1000))

  useEffect(() => {
    if (remaining === 0) return
    const timeout = window.setTimeout(() => setNow(Date.now()), 1000)
    return () => window.clearTimeout(timeout)
  }, [remaining, now])

  function start(seconds: number) {
    const time = Date.now()
    setNow(time)
    setDeadline(time + seconds * 1000)
  }

  return { remaining, start }
}
