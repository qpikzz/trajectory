import {
  forwardRef,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react'
import { cn } from '../../lib/cn'

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-4"
    >
      <path d="m5 12 4 4L19 6" />
    </svg>
  )
}

export interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean
  leadingIcon?: ReactNode
}

export const Chip = forwardRef<HTMLButtonElement, ChipProps>(function Chip(
  {
    selected = false,
    leadingIcon,
    className,
    children,
    type = 'button',
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-pressed={selected}
      className={cn(
        'motion-standard focus-ring inline-flex min-h-9 items-center justify-center gap-2 rounded-pill border px-3 type-body-sm font-medium',
        selected
          ? 'border-teal-500 bg-teal-500 text-ink-on-teal'
          : 'border-border bg-surface text-ink-2 hover:border-teal-500 hover:text-teal-500',
        className,
      )}
      {...rest}
    >
      {selected ? <CheckIcon /> : leadingIcon}
      <span>{children}</span>
    </button>
  )
})
