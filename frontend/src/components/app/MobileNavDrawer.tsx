import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useI18n } from '../../i18n/useI18n'
import { Icon } from '../ui/Icon'

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'

export interface MobileNavDrawerProps {
  open: boolean
  onClose: () => void
  children: ReactNode
  label?: string
}

export function MobileNavDrawer({
  open,
  onClose,
  children,
  label,
}: MobileNavDrawerProps) {
  const { t } = useI18n()
  const panelRef = useRef<HTMLDivElement>(null)
  const previouslyFocused = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) {
      return
    }

    previouslyFocused.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null

    const panel = panelRef.current
    const first = panel?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)
    first?.focus()

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }

      if (event.key !== 'Tab' || !panel) {
        return
      }

      const nodes = Array.from(
        panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      )

      if (nodes.length === 0) {
        event.preventDefault()
        panel.focus()
        return
      }

      const firstNode = nodes[0]
      const lastNode = nodes[nodes.length - 1]

      if (event.shiftKey && document.activeElement === firstNode) {
        event.preventDefault()
        lastNode.focus()
      } else if (!event.shiftKey && document.activeElement === lastNode) {
        event.preventDefault()
        firstNode.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)

    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
      previouslyFocused.current?.focus()
    }
  }, [onClose, open])

  if (!open) {
    return null
  }

  return createPortal(
    <div className="safe-viewport fixed inset-0 z-50 md:hidden">
      <div
        className="modal-backdrop absolute inset-0"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            onClose()
          }
        }}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label ?? t('app.shell.navigation')}
        tabIndex={-1}
        className="relative h-full w-66 max-w-full bg-bg-raised shadow-2"
      >
        <button
          type="button"
          aria-label={t('app.nav.closeMenu')}
          title={t('app.nav.closeMenu')}
          onClick={onClose}
          className="focus-ring absolute right-2 top-3 z-10 flex min-h-11 min-w-11 items-center justify-center rounded-sm text-ink-2 hover:bg-teal-100 hover:text-teal-500"
        >
          <Icon name="close" size={20} />
        </button>
        {children}
      </div>
    </div>,
    document.body,
  )
}
