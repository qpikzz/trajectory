import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react'
import { cn } from '../../lib/cn'

export interface CheckboxProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: ReactNode
  description?: ReactNode
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  function Checkbox(
    { label, description, id, className, ...rest },
    ref,
  ) {
    const generatedId = useId()
    const inputId = id ?? generatedId
    const descriptionId = `${inputId}-description`

    return (
      <label
        htmlFor={inputId}
        className="inline-flex min-h-11 cursor-pointer items-start gap-3 type-body text-ink"
      >
        <input
          ref={ref}
          id={inputId}
          type="checkbox"
          aria-describedby={description ? descriptionId : undefined}
          className={cn(
            'mt-0.5 size-6 shrink-0 cursor-pointer accent-teal-500 focus-ring',
            className,
          )}
          {...rest}
        />
        <span className="flex flex-col gap-1">
          <span>{label}</span>
          {description ? (
            <span id={descriptionId} className="type-caption text-ink-muted">
              {description}
            </span>
          ) : null}
        </span>
      </label>
    )
  },
)
