import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import type { ToastItem } from './toast-context'

const variantClasses: Record<ToastItem['variant'], string> = {
  info: 'text-teal-500',
  success: 'text-success',
  warning: 'text-warning',
  error: 'text-error',
}

const variantIcons: Record<ToastItem['variant'], string> = {
  info: 'M12 16v-5M12 8h.01',
  success: 'm5 12 4 4L19 6',
  warning: 'M12 8v5M12 16h.01',
  error: 'M8 8l8 8M16 8l-8 8',
}

export interface ToastProps {
  item: ToastItem
  onDismiss: (id: number) => void
}

export function Toast({ item, onDismiss }: ToastProps) {
  const { t } = useI18n()

  return (
    <div
      role={item.assertive ? 'alert' : 'status'}
      className="toast-card flex items-start gap-3 rounded-md border border-border-subtle bg-surface p-4 text-ink shadow-2"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={cn(
          'mt-0.5 size-5 shrink-0',
          variantClasses[item.variant],
        )}
      >
        <circle cx="12" cy="12" r="9" />
        <path d={variantIcons[item.variant]} />
      </svg>
      <p className="type-body-sm">{item.message}</p>
      <button
        type="button"
        aria-label={t('common.actions.dismiss')}
        title={t('common.actions.dismiss')}
        onClick={() => onDismiss(item.id)}
        className="focus-ring motion-standard ml-auto flex min-h-11 min-w-11 items-center justify-center rounded-sm text-current hover:opacity-75"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          className="size-4"
        >
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
    </div>
  )
}
