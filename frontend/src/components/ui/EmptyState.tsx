import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

export interface EmptyStateProps {
  illustration?: ReactNode
  title: string
  description?: string
  action?: ReactNode
  className?: string
}

export function EmptyState({
  illustration,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center gap-4 py-10 text-center',
        className,
      )}
    >
      {illustration ? (
        <div aria-hidden="true" className="text-teal-500">
          {illustration}
        </div>
      ) : null}
      <div className="flex flex-col gap-2">
        <h3 className="type-title text-ink">{title}</h3>
        {description ? (
          <p className="type-body-sm text-ink-2">{description}</p>
        ) : null}
      </div>
      {action}
    </div>
  )
}
