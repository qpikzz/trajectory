import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { measureSidebarFitWidth } from './sidebar-metrics'

export const NAV_WIDTH_STORAGE_KEY = 'trajectory.nav-width'
export const NAV_COLLAPSED_STORAGE_KEY = 'trajectory.nav-collapsed'

export const NAV_DEFAULT_WIDTH = 264
export const NAV_MIN_WIDTH = 232
export const NAV_MAX_WIDTH = 384
export const NAV_RAIL_WIDTH = 72
export const NAV_KEYBOARD_STEP = 16

const NAV_EXPAND_DRAG_DISTANCE = 24

interface DragState {
  pointerId: number
  startX: number
  startWidth: number
  expanded: boolean
}

function clampStoredWidth(value: number) {
  return Math.round(
    Math.min(NAV_MAX_WIDTH, Math.max(NAV_RAIL_WIDTH, value)),
  )
}

function readStoredWidth() {
  if (typeof window === 'undefined') {
    return NAV_DEFAULT_WIDTH
  }

  try {
    const stored = Number(window.localStorage.getItem(NAV_WIDTH_STORAGE_KEY))
    return Number.isFinite(stored) && stored > 0
      ? clampStoredWidth(stored)
      : NAV_DEFAULT_WIDTH
  } catch {
    return NAV_DEFAULT_WIDTH
  }
}

function readCollapsedPreference() {
  if (typeof window === 'undefined') {
    return false
  }

  try {
    return window.localStorage.getItem(NAV_COLLAPSED_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

export function useSidebarResize() {
  const [width, setWidthState] = useState(readStoredWidth)
  const [collapsed, setCollapsedState] = useState(readCollapsedPreference)
  const [isResizing, setIsResizing] = useState(false)
  const widthRef = useRef(width)
  const collapsedRef = useRef(collapsed)
  const contentMinWidthRef = useRef(0)
  const asideRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const detachRef = useRef<(() => void) | null>(null)

  const getMinExpandedWidth = useCallback(() => {
    const measured = contentMinWidthRef.current
    return measured > NAV_RAIL_WIDTH ? measured : NAV_MIN_WIDTH
  }, [])

  const applyWidth = useCallback(
    (nextWidth: number) => {
      const next = Math.round(
        Math.min(
          NAV_MAX_WIDTH,
          Math.max(getMinExpandedWidth(), nextWidth),
        ),
      )
      widthRef.current = next
      setWidthState(next)
    },
    [getMinExpandedWidth],
  )

  const applyCollapsed = useCallback((nextCollapsed: boolean) => {
    collapsedRef.current = nextCollapsed
    setCollapsedState(nextCollapsed)
  }, [])

  const persist = useCallback(() => {
    try {
      window.localStorage.setItem(
        NAV_WIDTH_STORAGE_KEY,
        String(widthRef.current),
      )
      window.localStorage.setItem(
        NAV_COLLAPSED_STORAGE_KEY,
        collapsedRef.current ? '1' : '0',
      )
    } catch {
      return
    }
  }, [])

  const detach = useCallback(() => {
    detachRef.current?.()
    detachRef.current = null
  }, [])

  const measureContentWidth = useCallback(() => {
    if (collapsedRef.current || dragRef.current) {
      return
    }

    const aside = asideRef.current
    if (!aside) {
      return
    }

    const measured = measureSidebarFitWidth(aside)
    if (measured <= 0) {
      return
    }

    contentMinWidthRef.current = Math.max(NAV_RAIL_WIDTH + 1, measured)

    if (widthRef.current < contentMinWidthRef.current) {
      widthRef.current = contentMinWidthRef.current
      setWidthState(contentMinWidthRef.current)
    }
  }, [])

  useLayoutEffect(() => {
    measureContentWidth()
  })

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') {
      return
    }

    const aside = asideRef.current
    if (!aside) {
      return
    }

    const observer = new ResizeObserver(() => measureContentWidth())
    observer.observe(aside)

    return () => observer.disconnect()
  }, [measureContentWidth])

  useEffect(() => {
    const fonts = document.fonts
    if (!fonts?.addEventListener) {
      return
    }

    fonts.addEventListener('loadingdone', measureContentWidth)
    return () => fonts.removeEventListener('loadingdone', measureContentWidth)
  }, [measureContentWidth])

  useEffect(() => detach, [detach])

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) {
        return
      }

      event.preventDefault()
      event.currentTarget.focus()

      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // Pointer capture is unavailable in older browsers and test DOM.
      }

      const startCollapsed = collapsedRef.current

      dragRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startWidth: startCollapsed ? NAV_RAIL_WIDTH : widthRef.current,
        expanded: !startCollapsed,
      }
      setIsResizing(true)

      const body = document.body
      const previousCursor = body.style.cursor
      const previousUserSelect = body.style.userSelect
      body.style.cursor = 'col-resize'
      body.style.userSelect = 'none'

      const onPointerMove = (moveEvent: PointerEvent) => {
        const drag = dragRef.current
        if (!drag || moveEvent.pointerId !== drag.pointerId) {
          return
        }

        const distance = moveEvent.clientX - drag.startX

        if (!drag.expanded) {
          if (distance >= NAV_EXPAND_DRAG_DISTANCE) {
            drag.expanded = true
            drag.startX = moveEvent.clientX
            drag.startWidth = Math.max(
              widthRef.current,
              getMinExpandedWidth(),
            )
            applyCollapsed(false)
            applyWidth(drag.startWidth)
          }
          return
        }

        const nextWidth = drag.startWidth + distance

        if (nextWidth < getMinExpandedWidth()) {
          drag.expanded = false
          drag.startX = moveEvent.clientX
          drag.startWidth = NAV_RAIL_WIDTH
          applyCollapsed(true)
          return
        }

        applyWidth(nextWidth)
      }

      const finish = () => {
        detach()
        dragRef.current = null
        setIsResizing(false)
        persist()
      }

      const cleanup = () => {
        window.removeEventListener('pointermove', onPointerMove)
        window.removeEventListener('pointerup', finish)
        window.removeEventListener('pointercancel', finish)
        window.removeEventListener('blur', finish)
        body.style.cursor = previousCursor
        body.style.userSelect = previousUserSelect
      }

      detachRef.current = cleanup
      window.addEventListener('pointermove', onPointerMove)
      window.addEventListener('pointerup', finish)
      window.addEventListener('pointercancel', finish)
      window.addEventListener('blur', finish)
    },
    [
      applyCollapsed,
      applyWidth,
      detach,
      getMinExpandedWidth,
      persist,
    ],
  )

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        applyCollapsed(!collapsedRef.current)
        persist()
        return
      }

      if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault()
        applyCollapsed(false)
        applyWidth(
          event.key === 'Home' ? getMinExpandedWidth() : NAV_MAX_WIDTH,
        )
        persist()
        return
      }

      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
        return
      }

      event.preventDefault()

      if (event.key === 'ArrowRight') {
        if (collapsedRef.current) {
          applyCollapsed(false)
          applyWidth(widthRef.current)
        } else {
          applyWidth(widthRef.current + NAV_KEYBOARD_STEP)
        }
        persist()
        return
      }

      if (collapsedRef.current) {
        return
      }

      if (widthRef.current <= getMinExpandedWidth()) {
        applyCollapsed(true)
      } else {
        applyWidth(widthRef.current - NAV_KEYBOARD_STEP)
      }
      persist()
    },
    [applyCollapsed, applyWidth, getMinExpandedWidth, persist],
  )

  const onDoubleClick = useCallback(() => {
    applyCollapsed(false)
    applyWidth(NAV_DEFAULT_WIDTH)
    persist()
  }, [applyCollapsed, applyWidth, persist])

  const expand = useCallback(() => {
    if (!collapsedRef.current) {
      return
    }

    applyCollapsed(false)
    applyWidth(widthRef.current)
    persist()
  }, [applyCollapsed, applyWidth, persist])

  return {
    width,
    collapsed,
    isResizing,
    renderedWidth: collapsed ? NAV_RAIL_WIDTH : width,
    sidebarRef: asideRef,
    onPointerDown,
    onKeyDown,
    onDoubleClick,
    expand,
  }
}
