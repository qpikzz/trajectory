import type { ReactNode } from 'react'
import { BrandLogo, EmptyState, GlassCard } from '../../components/ui'

interface ErrorPageProps {
  title: string
  description: string
  action?: ReactNode
}

export function ErrorPage({ title, description, action }: ErrorPageProps) {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-bg-base px-4 py-10 text-ink md:px-8">
      <div
        aria-hidden="true"
        className="decor-circle decor-circle-coral decor-circle-lg -right-16 top-10"
      />
      <div
        aria-hidden="true"
        className="decor-circle decor-circle-slate decor-circle-md -left-10 bottom-16"
      />
      <div className="relative w-full max-w-reading">
        <div className="mb-6 flex justify-center">
          <BrandLogo size="lg" />
        </div>
        <GlassCard>
          <EmptyState
            title={title}
            description={description}
            action={action}
            titleLevel="h1"
          />
        </GlassCard>
      </div>
    </main>
  )
}
