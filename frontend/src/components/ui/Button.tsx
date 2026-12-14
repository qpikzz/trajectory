import {
  forwardRef,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'accent'
  | 'ghost'
  | 'destructive'

export type ButtonSize = 'sm' | 'md' | 'lg'

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-teal-500 text-ink-on-teal hover:bg-primary-hover active:bg-primary-active',
  secondary:
    'border border-teal-500 bg-transparent text-teal-500 hover:bg-teal-100',
  accent: 'bg-coral-500 text-ink-on-accent hover:bg-accent-hover',
  ghost: 'bg-transparent text-ink-2 hover:bg-bg-raised',
  destructive: 'bg-error text-ink-on-error hover:opacity-90',
}

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'min-h-9 px-3',
  md: 'min-h-11 px-4',
  lg: 'min-h-13 px-6',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  leadingIcon?: ReactNode
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = 'primary',
      size = 'md',
      loading = false,
      leadingIcon,
      className,
      children,
      disabled,
      type = 'button',
      ...rest
    },
    ref,
  ) {
    const { t } = useI18n()

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        data-variant={variant}
        className={cn(
          'motion-standard focus-ring inline-flex items-center justify-center gap-2 rounded-sm type-button disabled:cursor-not-allowed disabled:opacity-45',
          variantClasses[variant],
          sizeClasses[size],
          className,
        )}
        {...rest}
      >
        {loading ? (
          <span
            aria-hidden="true"
            className="size-4 animate-spin rounded-pill border-2 border-current border-t-transparent motion-reduce:animate-none"
          />
        ) : (
          leadingIcon
        )}
        <span>{children}</span>
        {loading ? (
          <span className="sr-only">{t('common.states.loading')}</span>
        ) : null}
      </button>
    )
  },
)
