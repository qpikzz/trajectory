import { cn } from '../../lib/cn'

export type DecorShape =
  | {
      kind: 'circle'
      tone: 'coral' | 'slate'
      size: 'sm' | 'md' | 'lg'
      className?: string
      keepMobile?: boolean
    }
  | {
      kind: 'dots' | 'grid'
      tone?: 'coral' | 'slate'
      className?: string
    }

interface DecorLayerProps {
  shapes: DecorShape[]
  className?: string
}

export function DecorLayer({ shapes, className }: DecorLayerProps) {
  return (
    <div aria-hidden="true" className={cn('decor-stage', className)}>
      {shapes.map((shape, index) => {
        if (shape.kind === 'circle') {
          return (
            <span
              key={`circle-${index}`}
              className={cn(
                'decor-circle',
                `decor-circle-${shape.tone}`,
                `decor-circle-${shape.size}`,
                shape.keepMobile && 'decor-keep-mobile',
                shape.className,
              )}
            />
          )
        }

        return (
          <span
            key={`${shape.kind}-${index}`}
            className={cn(
              shape.kind === 'dots' ? 'decor-dots' : 'decor-grid',
              shape.kind === 'grid' &&
                shape.tone === 'slate' &&
                'decor-grid-slate',
              shape.className,
            )}
          />
        )
      })}
    </div>
  )
}
