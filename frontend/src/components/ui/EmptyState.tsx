import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

export interface EmptyStateProps {
  illustration?: ReactNode
  title: string
  description?: string
  action?: ReactNode
  className?: string
  titleLevel?: 'h1' | 'h2' | 'h3'
}

export function EmptyState({
  illustration,
  title,
  description,
  action,
  className,
  titleLevel = 'h3',
}: EmptyStateProps) {
  const Heading = titleLevel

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
        <Heading className="type-title text-ink">{title}</Heading>
        {description ? (
          <p className="type-body-sm text-ink-2">{description}</p>
        ) : null}
      </div>
      {action}
    </div>
  )
}
