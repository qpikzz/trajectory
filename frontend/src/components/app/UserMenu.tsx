import { useEffect, useId, useRef, useState, type MouseEvent } from 'react'
import { PlanBadge } from './PlanBadge'
import { clearStoredTabs } from '../../app/tabs'
import { logout } from '../../auth/api'
import { clearDevAuth } from '../../auth/dev-auth'
import { useAuth } from '../../auth/useAuth'
import { useI18n } from '../../i18n/useI18n'
import { useRouter } from '../../router/useRouter'
import { cn } from '../../lib/cn'
import { isStaticPrecache } from '../../pwa/cache'
import { Icon, type IconName } from '../ui/Icon'

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'

const accountLinks: Array<{ path: string; labelKey: string; icon: IconName }> = [
  { path: '/profile', labelKey: 'app.sections.profile', icon: 'profile' },
  { path: '/settings', labelKey: 'app.sections.settings', icon: 'settings' },
  { path: '/plans', labelKey: 'app.sections.plans', icon: 'plans' },
]

async function clearServiceWorkerCaches() {
  if (typeof caches === 'undefined') {
    return
  }

  try {
    const keys = await caches.keys()
    await Promise.all(keys.filter((key) => !isStaticPrecache(key)).map((key) => caches.delete(key)))
  } catch {
    return
  }
}

function getInitials(name: string, locale: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? '')
    .join('')

  return letters.toLocaleUpperCase(locale)
}

export interface UserMenuProps {
  collapsed?: boolean
  onAfterNavigate?: () => void
}

export function UserMenu({ collapsed = false, onAfterNavigate }: UserMenuProps) {
  const { user, signOut } = useAuth()
  const { locale, t } = useI18n()
  const { navigate, location } = useRouter()
  const [open, setOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const panelId = useId()

  useEffect(() => {
    if (!open) {
      return
    }

    const panel = panelRef.current
    const first = panel?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)
    first?.focus()

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (
        target instanceof Node &&
        !panelRef.current?.contains(target) &&
        !buttonRef.current?.contains(target)
      ) {
        setOpen(false)
      }
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        buttonRef.current?.focus()
      }
    }

    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)

    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  if (!user) {
    return null
  }

  const initials = getInitials(user.displayName, locale)

  const handleAccountNavigate = (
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
    setOpen(false)
    navigate(path)
    onAfterNavigate?.()
  }

  const handleLogout = async () => {
    if (signingOut) {
      return
    }

    setSigningOut(true)

    try {
      if (!clearDevAuth(user)) await logout()
    } catch {
      // The server session may be unreachable; local sign-out still proceeds.
    }

    clearStoredTabs()
    try {
      window.sessionStorage.clear()
    } catch {
      // Storage can be unavailable in private modes.
    }
    await clearServiceWorkerCaches()

    signOut()
    setOpen(false)
    navigate('/login', { replace: true })
    setSigningOut(false)
  }

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label={t('app.user.menu')}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          'focus-ring motion-standard flex w-full items-center gap-3 rounded-sm p-2 text-left hover:bg-teal-100',
          collapsed ? 'md:justify-center' : '',
        )}
      >
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-pill bg-teal-500 type-button text-ink-on-teal"
        >
          {initials || <Icon name="profile" size={20} />}
        </span>
        <span className={cn('min-w-0 flex-1', collapsed ? 'md:hidden' : '')}>
          <span className="block truncate type-body-sm font-medium text-ink">
            {user.displayName}
          </span>
          <span className="block truncate type-caption text-ink-2">
            @{user.username} <PlanBadge plan={user.plan} />
          </span>
        </span>
        <Icon
          name={open ? 'chevronLeft' : 'chevronRight'}
          size={16}
          className={cn('text-ink-2', collapsed ? 'md:hidden' : '')}
        />
      </button>

      {open ? (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label={t('app.user.menu')}
          className={cn(
            'absolute bottom-full left-0 z-30 mb-2 flex max-h-80 w-66 flex-col gap-3 overflow-y-auto rounded-md border border-border-subtle bg-surface p-3 shadow-2',
            collapsed ? 'md:bottom-0 md:left-full md:mb-0 md:ml-2' : 'max-w-full',
          )}
        >
          <div className="flex items-center gap-3 border-b border-border-subtle pb-3">
            <span
              aria-hidden="true"
              className="flex size-10 shrink-0 items-center justify-center rounded-pill bg-teal-500 type-button text-ink-on-teal"
            >
              {initials || <Icon name="profile" size={20} />}
            </span>
            <span className="min-w-0">
              <span className="block truncate type-body-sm font-medium text-ink">
                {user.displayName}
              </span>
              <span className="block truncate type-caption text-ink-2">
                @{user.username} <PlanBadge plan={user.plan} />
              </span>
            </span>
          </div>

          <div className="flex flex-col gap-1 border-b border-border-subtle pb-3">
            {accountLinks.map((link) => (
              <a
                key={link.path}
                href={link.path}
                onClick={(event) => handleAccountNavigate(event, link.path)}
                aria-current={location.pathname === link.path ? 'page' : undefined}
                className={cn(
                  'focus-ring motion-standard flex min-h-11 items-center gap-2 rounded-sm px-3 type-button hover:bg-teal-100 hover:text-teal-500',
                  location.pathname === link.path ? 'bg-teal-100 text-teal-500' : 'text-ink-2',
                )}
              >
                <Icon name={link.icon} size={20} />
                {t(link.labelKey)}
              </a>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void handleLogout()}
            disabled={signingOut}
            className="focus-ring motion-standard flex min-h-11 items-center gap-2 rounded-sm px-3 type-button text-error hover:bg-error-100 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Icon name="logout" size={20} />
            {t('app.user.logout')}
          </button>
        </div>
      ) : null}
    </div>
  )
}
