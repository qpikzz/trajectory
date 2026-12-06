import { useId } from 'react'
import { cn } from '../../lib/cn'

export interface Option {
  id: string
  label: string
}

interface OptionGroupProps {
  legend: string
  hint?: string
  name: string
  options: Option[]
  value: string | null
  onChange: (value: string) => void
  error?: string
  columns?: 1 | 2
  hideLegend?: boolean
}

export function OptionGroup({
  legend,
  hint,
  name,
  options,
  value,
  onChange,
  error,
  columns = 1,
  hideLegend = false,
}: OptionGroupProps) {
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = [hint ? hintId : null, error ? errorId : null]
    .filter(Boolean)
    .join(' ')

  return (
    <fieldset
      aria-describedby={describedBy || undefined}
      aria-invalid={error ? true : undefined}
      className="flex flex-col gap-3"
    >
      <legend className={hideLegend ? 'sr-only' : 'type-body font-medium text-ink'}>
        {legend}
      </legend>
      {hint ? (
        <p id={hintId} className="type-caption text-ink-muted">
          {hint}
        </p>
      ) : null}
      <div
        className={cn(
          'grid gap-2',
          columns === 2 ? 'sm:grid-cols-2' : null,
        )}
      >
        {options.map((option) => {
          const checked = value === option.id
          return (
            <label
              key={option.id}
              className={cn(
                'motion-standard flex min-h-12 cursor-pointer items-center gap-3 rounded-sm border px-3 py-2 type-body',
                'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-teal-500',
                checked
                  ? 'border-teal-500 bg-teal-100 text-ink'
                  : 'border-border bg-surface text-ink-2 hover:border-teal-500',
              )}
            >
              <input
                type="radio"
                name={name}
                value={option.id}
                checked={checked}
                onChange={() => onChange(option.id)}
                className="sr-only"
              />
              <span
                aria-hidden="true"
                className={cn(
                  'flex size-5 shrink-0 items-center justify-center rounded-pill border-2',
                  checked ? 'border-teal-500' : 'border-border',
                )}
              >
                {checked ? (
                  <span className="size-2.5 rounded-pill bg-teal-500" />
                ) : null}
              </span>
              <span>{option.label}</span>
            </label>
          )
        })}
      </div>
      {error ? (
        <p id={errorId} role="alert" className="type-caption text-error">
          {error}
        </p>
      ) : null}
    </fieldset>
  )
}
