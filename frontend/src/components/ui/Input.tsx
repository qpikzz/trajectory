import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
} from 'react'
import { cn } from '../../lib/cn'

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  error?: string
  hint?: string
  containerClassName?: string
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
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
  const generatedId = useId()
  const inputId = id ?? generatedId
  const errorId = `${inputId}-error`
  const hintId = `${inputId}-hint`
  const describedBy = [error ? errorId : null, hint && !error ? hintId : null]
    .filter(Boolean)
    .join(' ')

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
      <input
        ref={ref}
        id={inputId}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        className={cn(
          'min-h-12 w-full rounded-sm border bg-surface px-3 type-body text-ink placeholder:text-ink-muted focus-ring',
          error ? 'border-error' : 'border-border',
          className,
        )}
        {...rest}
      />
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
})
