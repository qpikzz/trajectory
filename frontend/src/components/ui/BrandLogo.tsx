import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'

export type BrandLogoSize = 'sm' | 'md' | 'lg'

export interface BrandLogoProps {
  size?: BrandLogoSize
  showName?: boolean
  className?: string
}

/** Render the actual wordmark, not a substitute typeface. */
export function BrandLogo({ size = 'md', showName = true, className }: BrandLogoProps) {
  const { t } = useI18n()
  const name = t('common.brand.name')
  const file = showName ? 'wordmark' : 'mark'
  return (
    <span className={cn('studio-brand', className)} data-size={size} data-kind={file}>
      <span className="sr-only">{name}</span>
      <img alt="" aria-hidden="true" src={`/brand/v4/${file}.svg`} className="studio-brand-img brand-icon-light" />
      <img alt="" aria-hidden="true" src={`/brand/v4/${file}-reverse.svg`} className="studio-brand-img brand-icon-mono" />
    </span>
  )
}
