import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'

export interface ProgressBarProps {
  value: number
  max?: number
  label?: string
  showValue?: boolean
  className?: string
}

export function ProgressBar({
  value,
  max = 100,
  label,
  showValue = true,
  className,
}: ProgressBarProps) {
  const { locale } = useI18n()
  const safeMax = max > 0 ? max : 100
  const safeValue = Math.min(Math.max(value, 0), safeMax)
  const percentage = (safeValue / safeMax) * 100
  const formattedValue = new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(safeValue / safeMax)

  return (
    <div className={cn('flex items-center gap-3', className)}>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={safeValue}
        className="h-1.5 w-full overflow-hidden rounded-pill bg-track"
      >
        <div
          className="h-full rounded-pill bg-teal-500"
          style={{ width: `${percentage}%` }}
        />
      </div>
      {showValue ? (
        <span className="type-caption tabular text-ink-2">{formattedValue}</span>
      ) : null}
    </div>
  )
}
