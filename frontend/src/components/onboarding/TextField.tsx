import { useId } from 'react'
import { cn } from '../../lib/cn'
import { charCount } from '../../lib/text'

interface TextFieldProps {
  label: string
  value: string
  onChange: (value: string) => void
  id?: string
  placeholder?: string
  maxLength?: number
  error?: string
  hint?: string
  optional?: string
  multiline?: boolean
  rows?: number
  autoComplete?: string
}

export function TextField({
  label,
  value,
  onChange,
  id,
  placeholder,
  maxLength,
  error,
  hint,
  optional,
  multiline = false,
  rows = 4,
  autoComplete,
}: TextFieldProps) {
  const generatedId = useId()
  const fieldId = id ?? generatedId
  const errorId = `${fieldId}-error`
  const hintId = `${fieldId}-hint`
  const counterId = `${fieldId}-counter`
  const describedBy = [
    error ? errorId : null,
    hint ? hintId : null,
    maxLength !== undefined ? counterId : null,
  ].filter(Boolean).join(' ')
  const count = charCount(value)
  const overLimit = maxLength !== undefined && count > maxLength
  const controlClassName = cn(
    'w-full rounded-sm border bg-surface px-3 py-2 type-body text-ink placeholder:text-ink-muted focus-ring',
    multiline ? 'min-h-28 resize-y' : 'min-h-12',
    error || overLimit ? 'border-error' : 'border-border',
  )

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={fieldId} className="type-body-sm font-medium text-ink">
        {label}
        {optional ? (
          <span className="ms-2 type-caption font-normal text-ink-muted">
            {optional}
          </span>
        ) : null}
      </label>
      {multiline ? (
        <textarea
          id={fieldId}
          value={value}
          rows={rows}
          placeholder={placeholder}
          aria-invalid={error || overLimit ? true : undefined}
          aria-describedby={describedBy || undefined}
          onChange={(event) => onChange(event.target.value)}
          className={controlClassName}
        />
      ) : (
        <input
          id={fieldId}
          value={value}
          placeholder={placeholder}
          autoComplete={autoComplete}
          aria-invalid={error || overLimit ? true : undefined}
          aria-describedby={describedBy || undefined}
          onChange={(event) => onChange(event.target.value)}
          className={controlClassName}
        />
      )}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="type-caption text-ink-muted">
          {hint ? <span id={hintId}>{hint}</span> : null}
        </span>
        {maxLength !== undefined ? (
          <span
            id={counterId}
            aria-live="polite"
            className={cn(
              'type-caption tabular',
              overLimit ? 'text-error' : 'text-ink-muted',
            )}
          >
            {count}/{maxLength}
          </span>
        ) : null}
      </div>
      {error ? (
        <p id={errorId} role="alert" className="type-caption text-error">
          {error}
        </p>
      ) : null}
    </div>
  )
}
