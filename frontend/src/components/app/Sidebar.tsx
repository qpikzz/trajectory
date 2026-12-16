import { useEffect, useId, useState, type KeyboardEvent, type MouseEvent, type Ref } from 'react'
import { routeDefinitions } from '../../app/route-policy'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { BrandLogo } from '../ui/BrandLogo'
import { Icon, type IconName } from '../ui/Icon'
import { ChatsPanel } from './ChatsPanel'
import { StorageTree } from './StorageTree'
import { UserMenu } from './UserMenu'
import { sectionActive } from './section-active'

type PanelId = 'elements' | 'storage' | 'chats'

const panelFromPath = (path: string): PanelId => {
  if (sectionActive('/storage', path)) return 'storage'
  if (sectionActive('/chat', path)) return 'chats'
  return 'elements'
}

const tabs: Array<{ id: PanelId; labelKey: string; icon: IconName }> = [
  { id: 'elements', labelKey: 'app.sidebar.tabs.elements', icon: 'home' },
  { id: 'storage', labelKey: 'app.sidebar.tabs.storage', icon: 'folder' },
  { id: 'chats', labelKey: 'app.sidebar.tabs.chats', icon: 'chat' },
]

const navIcons: Record<string, IconName> = {
  home: 'home',
  schedule: 'schedule',
  subjects: 'subjects',
  progress: 'progress',
}

const elementIds = ['home', 'schedule', 'subjects', 'progress']

const elementLabelKey = (id: string, fallback: string) =>
  id === 'subjects' ? 'app.nav.subjects' : fallback

export const SIDEBAR_MODES_TWO_COLUMN_WIDTH = 232

export type SidebarModesLayout = 'row' | 'two-column' | 'column'

function resolveModesLayout(
  collapsed: boolean,
  width: number | undefined,
): SidebarModesLayout {
  if (collapsed) return 'column'
  if (width !== undefined && width < SIDEBAR_MODES_TWO_COLUMN_WIDTH) {
    return 'two-column'
  }
  return 'row'
}

const routesById = new Map(routeDefinitions.map((route) => [route.id, route]))

const storageActions: Array<{ id: string; path: string; labelKey: string; icon: IconName }> = [
  { id: 'graph', path: '/notes', labelKey: 'notes.graph.title', icon: 'graph' },
  { id: 'new-note', path: '/storage?new=note', labelKey: 'app.sidebar.storage.newNote', icon: 'notePlus' },
  { id: 'new-folder', path: '/storage?new=folder', labelKey: 'app.sidebar.storage.newFolder', icon: 'folderPlus' },
  { id: 'upload', path: '/storage?upload=1', labelKey: 'app.sidebar.storage.upload', icon: 'upload' },
]

export interface SidebarProps {
  activePath: string
  collapsed?: boolean
  width?: number
  resizing?: boolean
  asideRef?: Ref<HTMLDivElement>
  onNavigate: (path: string) => boolean
  onAfterNavigate?: () => void
  onExpand?: () => void
  onOpenSearch?: () => void
  onStorageChange?: (update?: { noteId: string; title: string }) => void
  storageRevision?: number
}

export function Sidebar({
  activePath,
  collapsed = false,
  width,
  resizing = false,
  asideRef,
  onNavigate,
  onAfterNavigate,
  onExpand,
  onOpenSearch,
  onStorageChange,
  storageRevision,
}: SidebarProps) {
  const { t } = useI18n()
  const sidebarId = useId()
  const [panel, setPanel] = useState<PanelId>(() => panelFromPath(activePath))

  useEffect(() => {
    setPanel(panelFromPath(activePath))
  }, [activePath])

  const handleLinkClick = (
    event: MouseEvent<HTMLAnchorElement>,
    path: string,
  ) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return
    }

    event.preventDefault()
    if (onNavigate(path)) {
      if (path === '/') setPanel('elements')
      onAfterNavigate?.()
    }
  }

  const panelLabel = tabs.find((tab) => tab.id === panel)?.labelKey ?? tabs[0].labelKey
  const modesLayout = resolveModesLayout(collapsed, width)
  const compactModes = modesLayout === 'column'

  const selectPanel = (nextPanel: PanelId) => {
    setPanel(nextPanel)
    if (compactModes) onExpand?.()
  }

  const moveMode = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const vertical = modesLayout !== 'row'
    const { key } = event
    let next: number
    if (key === 'Home') next = 0
    else if (key === 'End') next = tabs.length - 1
    else if (key === 'ArrowRight' || (vertical && key === 'ArrowDown')) {
      next = (index + 1) % tabs.length
    } else if (key === 'ArrowLeft' || (vertical && key === 'ArrowUp')) {
      next = (index + tabs.length - 1) % tabs.length
    } else return

    event.preventDefault()
    setPanel(tabs[next].id)
    event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus()
  }

  const railItems: Array<{
    id: string
    path: string
    labelKey: string
    icon: IconName
    active: boolean
  }> =
    panel === 'storage'
      ? [
          {
            id: 'storage-root',
            path: '/storage',
            labelKey: 'app.sections.storage',
            icon: 'storage',
            active: sectionActive('/storage', activePath),
          },
          ...storageActions.map((action) => ({
            id: action.id,
            path: action.path,
            labelKey: action.labelKey,
            icon: action.icon,
            active: action.path === activePath,
          })),
        ]
      : panel === 'chats'
        ? [
            {
              id: 'chat-root',
              path: '/chat',
              labelKey: 'app.sidebar.chats.open',
              icon: 'chat',
              active: sectionActive('/chat', activePath),
            },
          ]
        : elementIds.flatMap((id) => {
            const route = routesById.get(id)
            if (!route) return []
            const active = sectionActive(route.path, activePath)
            return [
              {
                id: route.id,
                path: route.path,
                labelKey: elementLabelKey(route.id, route.labelKey),
                icon: navIcons[route.id] ?? 'notes',
                active,
              },
            ]
          })

  return (
    <aside
      ref={asideRef}
      className={cn(
        'studio-sidebar nav-width relative flex h-full w-66 shrink-0 flex-col bg-bg-raised p-2',
        resizing ? 'nav-width-resizing' : '',
      )}
      style={width === undefined ? undefined : { width }}
    >
      <div
        className={cn(
          'studio-sidebar-brand flex shrink-0 items-center gap-2 px-2 pb-3 pt-2',
          collapsed ? 'md:justify-center md:px-0' : '',
        )}
      >
        <a
          href="/"
          onClick={(event) => handleLinkClick(event, '/')}
          className="focus-ring rounded-sm"
        >
          <BrandLogo size="sm" showName={!collapsed} />
        </a>
      </div>

      <div
        data-sidebar-modes
        data-modes-layout={modesLayout}
        className={cn(
          'studio-mode-row mb-2 shrink-0 gap-1',
          compactModes
            ? 'flex flex-col items-center border-b border-border-subtle pb-3'
            : modesLayout === 'two-column'
              ? 'grid grid-cols-2'
              : 'grid grid-cols-4',
        )}
      >
        <div
          role="tablist"
          aria-label={t('app.sidebar.tabs.label')}
          aria-orientation={compactModes ? 'vertical' : 'horizontal'}
          className="contents"
        >
          {tabs.map((tab, index) => {
            const active = panel === tab.id
            const label = t(tab.labelKey)
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`${sidebarId}-tab-${tab.id}`}
                aria-label={label}
                aria-selected={active}
                aria-controls={active ? `${sidebarId}-panel` : undefined}
                tabIndex={active ? 0 : -1}
                onKeyDown={(event) => moveMode(event, index)}
                title={label}
                onClick={() => selectPanel(tab.id)}
                className={cn(
                  'focus-ring motion-standard flex items-center justify-center rounded-sm px-1',
                  compactModes ? 'size-11 shrink-0' : 'min-h-11 min-w-0',
                  active
                    ? 'bg-teal-500 text-ink-on-teal shadow-1'
                    : 'text-ink-2 hover:bg-teal-100 hover:text-teal-500',
                )}
              >
                <Icon name={tab.icon} size={20} className="shrink-0" />
              </button>
            )
          })}
        </div>
        <button
          type="button"
          aria-label={t('app.sidebar.tabs.search')}
          aria-haspopup="dialog"
          title={t('app.sidebar.tabs.search')}
          onClick={onOpenSearch}
          className={cn(
            'focus-ring motion-standard flex items-center justify-center rounded-sm px-1 text-ink-2 hover:bg-teal-100 hover:text-teal-500',
            compactModes ? 'size-11 shrink-0' : 'min-h-11 min-w-0',
          )}
        >
          <Icon name="search" size={20} className="shrink-0" />
        </button>
      </div>

      {collapsed ? (
        <nav
          aria-label={t(panelLabel)}
          data-sidebar-rail
          className="flex flex-col items-center gap-1 pb-3"
        >
          {railItems.map((item) => (
            <a
              key={item.id}
              href={item.path}
              onClick={(event) => handleLinkClick(event, item.path)}
              aria-current={item.active ? 'page' : undefined}
              title={t(item.labelKey)}
              className={cn(
                'focus-ring motion-standard flex size-11 shrink-0 items-center justify-center rounded-sm',
                item.active
                  ? 'bg-teal-100 text-teal-500'
                  : 'text-ink-2 hover:bg-teal-100 hover:text-teal-500',
              )}
            >
              <Icon name={item.icon} size={20} />
              <span className="sr-only">{t(item.labelKey)}</span>
            </a>
          ))}
        </nav>
      ) : null}

      <div
        role="tabpanel"
        id={`${sidebarId}-panel`}
        aria-labelledby={`${sidebarId}-tab-${panel}`}
        className={cn(
          'flex min-h-0 flex-1 flex-col overflow-y-auto border-t border-border-subtle pt-3',
          collapsed ? 'md:hidden' : '',
        )}
      >
        <p className="studio-nav-title">
          {t(panel === 'elements' ? 'app.sidebar.study' : panelLabel)}
        </p>

        {panel === 'elements' ? (
          <nav aria-label={t('app.shell.navigation')} className="flex flex-col gap-0.5">
            {elementIds.map((id) => {
              const route = routesById.get(id)
              if (!route) return null
              const active = sectionActive(route.path, activePath)
              const label = t(elementLabelKey(route.id, route.labelKey))
              return (
                <div key={route.id}>
                  {route.id === 'progress' ? (
                    <p className="studio-nav-title studio-nav-results">{t('app.sidebar.results')}</p>
                  ) : null}
                  <a
                    href={route.path}
                    onClick={(event) => handleLinkClick(event, route.path)}
                    aria-current={active ? 'page' : undefined}
                    data-sidebar-item
                    className={cn(
                      'focus-ring motion-standard flex min-h-11 items-center gap-3 rounded-sm px-3 type-button',
                      active
                        ? 'bg-teal-100 text-teal-500'
                        : 'text-ink-2 hover:bg-teal-100 hover:text-teal-500',
                    )}
                  >
                    <Icon name={navIcons[route.id] ?? 'notes'} size={20} data-sidebar-icon />
                    <span data-sidebar-label className="truncate">{label}</span>
                  </a>
                </div>
              )
            })}
          </nav>
        ) : null}

        {panel === 'storage' ? (
          <div className="flex min-h-0 flex-col gap-3">
            <div className="flex flex-col gap-0.5">
              {storageActions.map((action) => (
                <a
                  key={action.id}
                  href={action.path}
                  onClick={(event) => handleLinkClick(event, action.path)}
                  data-sidebar-item
                  className="focus-ring motion-standard flex min-h-11 items-center gap-3 rounded-sm px-3 type-button text-ink-2 hover:bg-teal-100 hover:text-teal-500"
                >
                  <Icon name={action.icon} size={20} data-sidebar-icon />
                  <span data-sidebar-label className="truncate">{t(action.labelKey)}</span>
                </a>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto border-t border-border-subtle pt-2">
              <StorageTree
                activePath={activePath}
                onNavigate={onNavigate}
                onAfterNavigate={onAfterNavigate}
                onStorageChange={onStorageChange}
                refreshKey={storageRevision}
              />
            </div>
          </div>
        ) : null}

        {panel === 'chats' ? (
          <ChatsPanel
            activePath={activePath}
            onNavigate={onNavigate}
            onAfterNavigate={onAfterNavigate}
          />
        ) : null}
      </div>

      <div className="studio-account mt-auto shrink-0 border-t border-border-subtle pt-3">
        <UserMenu collapsed={collapsed} onAfterNavigate={onAfterNavigate} />
      </div>
    </aside>
  )
}
