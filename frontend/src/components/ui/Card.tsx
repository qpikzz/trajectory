import { forwardRef, type HTMLAttributes } from 'react'
import { cn } from '../../lib/cn'

export type CardProps = HTMLAttributes<HTMLDivElement>

export const Card = forwardRef<HTMLDivElement, CardProps>(function Card(
  { className, ...rest },
  ref,
) {
  return (
    <div
      ref={ref}
      className={cn('rounded-md bg-surface p-6 shadow-1', className)}
      {...rest}
    />
  )
})

export const GlassCard = forwardRef<HTMLDivElement, CardProps>(
  function GlassCard({ className, ...rest }, ref) {
    return <div ref={ref} className={cn('glass p-6', className)} {...rest} />
  },
)

export const GlassLiteCard = forwardRef<HTMLDivElement, CardProps>(
  function GlassLiteCard({ className, ...rest }, ref) {
    return <div ref={ref} className={cn('glass-lite p-6', className)} {...rest} />
  },
)
