import { useEffect, useId, useRef, useState } from 'react'
import { clearStoredTabs } from '../../app/tabs'
import { logout } from '../../auth/api'
import { clearDevAuth } from '../../auth/dev-auth'
import { useAuth } from '../../auth/useAuth'
import { useI18n } from '../../i18n/useI18n'
import { useRouter } from '../../router/useRouter'
import { cn } from '../../lib/cn'
import { isStaticPrecache } from '../../pwa/cache'
import { Icon } from '../ui/Icon'
import { ThemeToggle } from '../ui/ThemeToggle'
import { useToast } from '../ui/useToast'

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'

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
}

export function UserMenu({ collapsed = false }: UserMenuProps) {
  const { user, signOut } = useAuth()
  const { locale, t } = useI18n()
  const { navigate } = useRouter()
  const { showToast } = useToast()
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

  const handleLogout = async () => {
    if (signingOut) {
      return
    }

    setSigningOut(true)

    try {
      if (!clearDevAuth(user)) await logout()
    } catch {
      showToast(t('auth.error.logout'), { variant: 'error' })
      setSigningOut(false)
      return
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
          <span className="block truncate type-caption text-ink-muted">
            @{user.username}
          </span>
        </span>
        <Icon
          name={open ? 'chevronLeft' : 'chevronRight'}
          size={16}
          className={cn('text-ink-muted', collapsed ? 'md:hidden' : '')}
        />
      </button>

      {open ? (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label={t('app.user.menu')}
          className={cn(
            'absolute bottom-16 left-0 z-30 flex w-66 flex-col gap-4 rounded-md border border-border-subtle bg-surface p-4 shadow-2',
            collapsed ? 'md:bottom-0 md:left-full' : 'max-w-full',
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
              <span className="block truncate type-caption text-ink-muted">
                @{user.username}
              </span>
            </span>
          </div>

          <ThemeToggle />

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
