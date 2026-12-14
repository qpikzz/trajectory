import { useId, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useI18n } from '../../i18n/useI18n'
import { Icon } from '../ui/Icon'
import { SearchPanel } from './SearchPanel'

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'

export interface SearchDialogProps {
  open: boolean
  onClose: () => void
  onNavigate: (path: string) => boolean
}

export function SearchDialog({ open, onClose, onNavigate }: SearchDialogProps) {
  const { t } = useI18n()
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const previouslyFocused = useRef<HTMLElement | null>(null)

  useLayoutEffect(() => {
    if (!open) return

    previouslyFocused.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null

    const panel = panelRef.current
    const input = panel?.querySelector<HTMLInputElement>('input[type="search"]')
    const first = input ?? panel?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)
    first?.focus()

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }

      if (event.key !== 'Tab' || !panel) return

      const nodes = Array.from(
        panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((node) => node.offsetParent !== null)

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

  if (!open) return null

  const handleNavigate = (path: string) => {
    const opened = onNavigate(path)
    onClose()
    return opened
  }

  return createPortal(
    <div
      className="modal-backdrop fixed inset-0 z-50 flex items-start justify-center p-4 md:pt-24"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="studio-search-sheet relative w-full max-w-reading overflow-y-auto rounded-lg bg-surface p-4 shadow-2 md:p-6"
      >
        <h2 id={titleId} className="sr-only">
          {t('app.sidebar.search.label')}
        </h2>
        <button
          type="button"
          aria-label={t('common.actions.close')}
          title={t('common.actions.close')}
          onClick={onClose}
          className="focus-ring motion-standard ml-auto flex min-h-11 min-w-11 items-center justify-center rounded-sm text-ink-2 hover:bg-teal-100 hover:text-teal-500"
        >
          <Icon name="close" size={20} />
        </button>
        <SearchPanel
          onNavigate={handleNavigate}
          showLabel={false}
        />
      </div>
    </div>,
    document.body,
  )
}
