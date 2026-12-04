import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'

export interface SkeletonProps {
  className?: string
  label?: string
}

export function Skeleton({ className, label }: SkeletonProps) {
  const { t } = useI18n()

  return (
    <div
      role="status"
      aria-label={label ?? t('common.states.loading')}
      className={cn(
        'h-4 w-full animate-pulse rounded-md bg-track motion-reduce:animate-none',
        className,
      )}
    />
  )
}
