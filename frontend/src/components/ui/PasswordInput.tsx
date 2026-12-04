import {
  forwardRef,
  useId,
  useState,
  type InputHTMLAttributes,
} from 'react'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'

function EyeIcon({ hidden }: { hidden: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-5"
    >
      <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z" />
      <circle cx="12" cy="12" r="3" />
      {hidden ? <path d="m4 4 16 16" /> : null}
    </svg>
  )
}

export interface PasswordInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string
  error?: string
  hint?: string
  containerClassName?: string
}

export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  function PasswordInput(
    {
      label,
      error,
      hint,
      id,
      required,
      className,
      containerClassName,
      ...rest
    },
    ref,
  ) {
    const { t } = useI18n()
    const [visible, setVisible] = useState(false)
    const generatedId = useId()
    const inputId = id ?? generatedId
    const errorId = `${inputId}-error`
    const hintId = `${inputId}-hint`
    const describedBy = [error ? errorId : null, hint && !error ? hintId : null]
      .filter(Boolean)
      .join(' ')
    const toggleLabel = visible
      ? t('common.actions.hidePassword')
      : t('common.actions.showPassword')

    return (
      <div className={cn('flex flex-col gap-2', containerClassName)}>
        <label htmlFor={inputId} className="type-body-sm font-medium text-ink">
          {label}
          {required ? (
            <span aria-hidden="true" className="text-error">
              {' *'}
            </span>
          ) : null}
        </label>
        <div className="relative">
          <input
            ref={ref}
            id={inputId}
            type={visible ? 'text' : 'password'}
            required={required}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy || undefined}
            className={cn(
              'min-h-12 w-full rounded-sm border bg-surface py-2 pl-3 pr-12 type-body text-ink placeholder:text-ink-muted focus-ring',
              error ? 'border-error' : 'border-border',
              className,
            )}
            {...rest}
          />
          <button
            type="button"
            aria-label={toggleLabel}
            title={toggleLabel}
            aria-pressed={visible}
            onClick={() => setVisible((current) => !current)}
            className="focus-ring motion-standard absolute inset-y-0 right-0 flex min-h-11 min-w-11 items-center justify-center rounded-sm text-ink-2 hover:text-teal-500"
          >
            <EyeIcon hidden={visible} />
          </button>
        </div>
        {hint && !error ? (
          <p id={hintId} className="type-caption text-ink-muted">
            {hint}
          </p>
        ) : null}
        {error ? (
          <p id={errorId} role="alert" className="type-caption text-error">
            {error}
          </p>
        ) : null}
      </div>
    )
  },
)
