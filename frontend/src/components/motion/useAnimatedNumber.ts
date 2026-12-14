import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from './useReducedMotion'

export function useAnimatedNumber(value: number) {
  const reducedMotion = useReducedMotion()
  const [shown, setShown] = useState(() => reducedMotion ? value : 0)
  const previous = useRef(shown)

  useEffect(() => {
    const from = previous.current
    if (reducedMotion || value === from) {
      previous.current = value
      setShown(value)
      return
    }

    let frame = 0
    const start = performance.now()
    const draw = (timestamp: number) => {
      const elapsed = Math.min(1, (timestamp - start) / 550)
      const eased = 1 - (1 - elapsed) ** 3
      previous.current = Math.round(from + (value - from) * eased)
      setShown(previous.current)
      if (elapsed < 1) frame = requestAnimationFrame(draw)
    }

    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [value, reducedMotion])

  return reducedMotion ? value : shown
}
