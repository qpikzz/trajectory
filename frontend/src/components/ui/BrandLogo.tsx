import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'

const iconSizes = {
  sm: 'h-6 w-6',
  md: 'h-8 w-8',
  lg: 'h-12 w-12',
} as const

export type BrandLogoSize = keyof typeof iconSizes

export interface BrandLogoProps {
  size?: BrandLogoSize
  showName?: boolean
  className?: string
}

export function BrandLogo({
  size = 'md',
  showName = true,
  className,
}: BrandLogoProps) {
  const { t } = useI18n()
  const name = t('common.brand.name')

  return (
    <span
      className={cn('inline-flex items-center gap-3', className)}
      role={showName ? undefined : 'img'}
      aria-label={showName ? undefined : name}
    >
      <img
        src="/brand/logo-icon.svg"
        alt=""
        aria-hidden="true"
        className={cn('brand-icon-light shrink-0', iconSizes[size])}
      />
      <img
        src="/brand/logo-mono-light.svg"
        alt=""
        aria-hidden="true"
        className={cn('brand-icon-mono shrink-0', iconSizes[size])}
      />
      {showName ? (
        <span className="font-heading font-bold text-teal-500">{name}</span>
      ) : null}
    </span>
  )
}
