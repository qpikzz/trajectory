import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { getTabDomId, type AppTab } from '../../app/tabs'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { Icon } from '../ui/Icon'

export interface TabBarProps {
  tabs: AppTab[]
  activePath: string | null
  onActivate: (path: string) => void
  onClose: (path: string) => void
}

export function TabBar({ tabs, activePath, onActivate, onClose }: TabBarProps) {
  const { t } = useI18n()
  const listRef = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    const rack = listRef.current
    if (!rack) return
    const ensureVisible = () => {
      const current = rack.querySelector('[aria-current="page"]')?.parentElement
      if (!current) return
      const outer = rack.getBoundingClientRect()
      const tab = current.getBoundingClientRect()
      if (tab.right > outer.right) rack.scrollLeft += tab.right - outer.right
      if (tab.left < outer.left) rack.scrollLeft -= outer.left - tab.left
    }
    ensureVisible()
    if (typeof ResizeObserver === 'undefined') return
    const resize = new ResizeObserver(ensureVisible)
    resize.observe(rack)
    return () => resize.disconnect()
  }, [activePath])

  const focusTab = (index: number) => {
    const tab = tabs[index]
    if (!tab) {
      return
    }
    onActivate(tab.path)
    requestAnimationFrame(() => {
      document.getElementById(getTabDomId(tab.routeKey))?.focus()
    })
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target
    if (!(target instanceof HTMLElement)) {
      return
    }

    const tabButton = target.closest<HTMLButtonElement>('[data-tab]')
    if (!tabButton) {
      return
    }

    const index = tabs.findIndex(
      (tab) => getTabDomId(tab.routeKey) === tabButton.id,
    )
    if (index < 0) {
      return
    }

    switch (event.key) {
      case 'ArrowRight':
        event.preventDefault()
        focusTab((index + 1) % tabs.length)
        break
      case 'ArrowLeft':
        event.preventDefault()
        focusTab((index - 1 + tabs.length) % tabs.length)
        break
      case 'Home':
        event.preventDefault()
        focusTab(0)
        break
      case 'End':
        event.preventDefault()
        focusTab(tabs.length - 1)
        break
      case 'Delete':
      case 'Backspace':
        event.preventDefault()
        onClose(tabButton.dataset.path ?? '')
        break
    }
  }

  return (
    <nav
      ref={listRef}
      aria-label={t('app.shell.tabs')}
      onKeyDown={handleKeyDown}
      className="studio-tab-rack flex min-w-0 flex-1 items-end gap-1 overflow-x-auto px-2"
    >
      {tabs.map((tab) => {
        const active = tab.path === activePath
        const title = tab.title ?? t(tab.labelKey)
        return (
          <div
            key={tab.path}
            className={cn(
              'studio-open-tab flex min-h-11 shrink-0 items-center rounded-t-sm border-b-2',
              active
                ? 'border-teal-500 bg-surface text-ink'
                : 'border-transparent text-ink-2 hover:bg-bg-raised',
            )}
          >
            <button
              type="button"
              data-tab
              id={getTabDomId(tab.routeKey)}
              data-path={tab.path}
              aria-current={active ? 'page' : undefined}
              tabIndex={active ? 0 : -1}
              onClick={() => onActivate(tab.path)}
              className="focus-ring flex min-h-11 min-w-11 items-center rounded-t-sm px-3 type-button"
            >
              <span className="max-w-40 truncate">{title}</span>
            </button>
            <button
              type="button"
              aria-label={t('app.tabs.close', { name: title })}
              title={t('common.actions.close')}
              onClick={() => onClose(tab.path)}
              className="focus-ring flex h-11 w-11 items-center justify-center rounded-sm text-ink-muted hover:text-ink"
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        )
      })}
    </nav>
  )
}
