import type { MouseEvent } from 'react'
import { routeDefinitions } from '../../app/route-policy'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { BrandLogo } from '../ui/BrandLogo'
import { Icon, type IconName } from '../ui/Icon'
import { UserMenu } from './UserMenu'

const navRoutes = routeDefinitions.filter((route) => route.nav)

const navIcons: Record<string, IconName> = {
  home: 'home',
  chat: 'chat',
  storage: 'storage',
  notes: 'notes',
  plan: 'plan',
  subjects: 'subjects',
  progress: 'progress',
  profile: 'profile',
  settings: 'settings',
  plans: 'plans',
}

export interface SidebarProps {
  activePath: string
  collapsed?: boolean
  showCollapseToggle?: boolean
  onToggleCollapsed?: () => void
  onNavigate: (path: string) => boolean
  onAfterNavigate?: () => void
}

export function Sidebar({
  activePath,
  collapsed = false,
  showCollapseToggle = false,
  onToggleCollapsed,
  onNavigate,
  onAfterNavigate,
}: SidebarProps) {
  const { t } = useI18n()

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
      onAfterNavigate?.()
    }
  }

  const quickActions = [
    {
      id: 'new-note',
      path: '/notes?new=1',
      labelKey: 'app.quickActions.newNote',
      icon: 'notePlus' as const,
    },
    {
      id: 'new-chat',
      path: '/chat?new=1',
      labelKey: 'app.quickActions.newChat',
      icon: 'chatPlus' as const,
    },
  ]

  return (
    <aside
      className={cn(
        'nav-width relative flex h-full w-full shrink-0 flex-col bg-bg-raised p-2',
        collapsed ? 'md:w-18' : 'md:w-66',
      )}
    >
      <div
        className={cn(
          'flex shrink-0 items-center gap-2 px-2 pb-4 pt-2',
          collapsed ? 'md:flex-col' : 'justify-between',
        )}
      >
        <a
          href="/"
          onClick={(event) => handleLinkClick(event, '/')}
          className="focus-ring rounded-sm"
        >
          <BrandLogo size="sm" showName={!collapsed} />
        </a>
        {showCollapseToggle ? (
          <button
            type="button"
            aria-label={t(
              collapsed ? 'app.nav.expand' : 'app.nav.collapse',
            )}
            title={t(collapsed ? 'app.nav.expand' : 'app.nav.collapse')}
            onClick={onToggleCollapsed}
            className="focus-ring motion-standard hidden min-h-11 min-w-11 items-center justify-center rounded-sm text-ink-2 hover:bg-teal-100 hover:text-teal-500 lg:flex"
          >
            <Icon name={collapsed ? 'chevronRight' : 'chevronLeft'} size={20} />
          </button>
        ) : null}
      </div>

      <nav
        aria-label={t('app.shell.navigation')}
        className="flex min-h-0 flex-col gap-1 overflow-y-auto p-1"
      >
        {navRoutes.map((route) => {
          const active =
            activePath === route.path ||
            (route.id === 'settings' && activePath.startsWith('/settings/')) ||
            (route.id === 'notes' && activePath.startsWith('/notes/'))
          const label = t(route.labelKey)
          return (
            <a
              key={route.id}
              href={route.path}
              onClick={(event) => handleLinkClick(event, route.path)}
              aria-current={active ? 'page' : undefined}
              title={collapsed ? label : undefined}
              className={cn(
                'focus-ring motion-standard flex h-11 shrink-0 items-center gap-3 rounded-sm px-3 type-button',
                collapsed ? 'md:justify-center md:px-0' : '',
                active
                  ? 'bg-teal-100 text-teal-500'
                  : 'text-ink-2 hover:bg-teal-100 hover:text-teal-500',
              )}
            >
              <Icon name={navIcons[route.id] ?? 'notes'} size={20} />
              <span className={cn('truncate', collapsed ? 'md:hidden' : '')}>
                {label}
              </span>
            </a>
          )
        })}
      </nav>

      <div className="mt-auto flex shrink-0 flex-col gap-1 border-t border-border-subtle pt-3">
        <p
          className={cn(
            'px-3 type-caption text-ink-muted',
            collapsed ? 'md:sr-only' : '',
          )}
        >
          {t('app.quickActions.title')}
        </p>
        {quickActions.map((action) => {
          const label = t(action.labelKey)
          return (
            <a
              key={action.id}
              href={action.path}
              onClick={(event) => handleLinkClick(event, action.path)}
              title={collapsed ? label : undefined}
              className={cn(
                'focus-ring motion-standard flex h-11 shrink-0 items-center gap-3 rounded-sm px-3 type-button text-ink-2 hover:bg-teal-100 hover:text-teal-500',
                collapsed ? 'md:justify-center md:px-0' : '',
              )}
            >
              <Icon name={action.icon} size={20} />
              <span className={cn('truncate', collapsed ? 'md:hidden' : '')}>
                {label}
              </span>
            </a>
          )
        })}
      </div>

      <div className="shrink-0 border-t border-border-subtle pt-3">
        <UserMenu collapsed={collapsed} />
      </div>
    </aside>
  )
}
