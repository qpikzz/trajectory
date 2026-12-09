import { useEffect, useState, type ReactNode } from 'react'
import { useAuth } from '../../auth/useAuth'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { useRouter } from '../../router/useRouter'
import {
  Button,
  EmptyState,
  GlassCard,
  Icon,
  ProgressBar,
  Skeleton,
} from '../../components/ui'

export const DASHBOARD_INTRO_STORAGE_KEY = 'trajectory.dashboard-intro'

type DashboardCardState = 'loading' | 'empty' | 'error'

interface DashboardCardProps {
  titleKey: string
  descriptionKey: string
  actionKey: string
  onAction: () => void
  illustration: ReactNode
  state?: DashboardCardState
  className?: string
}

function DashboardCard({
  titleKey,
  descriptionKey,
  actionKey,
  onAction,
  illustration,
  state = 'empty',
  className,
}: DashboardCardProps) {
  const { t } = useI18n()

  if (state === 'error') {
    return (
      <GlassCard className={cn('dashboard-card h-full', className)}>
        <EmptyState
          titleLevel="h2"
          illustration={illustration}
          title={t('dashboard.errorTitle')}
          description={t('dashboard.errorDescription')}
          action={
            <Button variant="secondary" size="sm" onClick={onAction}>
              {t('common.actions.retry')}
            </Button>
          }
        />
      </GlassCard>
    )
  }

  if (state === 'loading') {
    return (
      <GlassCard className={cn('dashboard-card h-full', className)}>
        <div
          aria-busy="true"
          aria-label={t('dashboard.skeletonTitle')}
          className="flex flex-col gap-4"
        >
          <Skeleton className="h-6 w-1/2" label={t('dashboard.skeletonTitle')} />
          <div
            aria-hidden="true"
            className="h-24 w-full animate-pulse rounded-md bg-track motion-reduce:animate-none"
          />
          <div
            aria-hidden="true"
            className="h-4 w-5/6 animate-pulse rounded-md bg-track motion-reduce:animate-none"
          />
        </div>
      </GlassCard>
    )
  }

  return (
    <GlassCard className={cn('dashboard-card h-full', className)}>
      <EmptyState
        titleLevel="h2"
        illustration={illustration}
        title={t(titleKey)}
        description={t(descriptionKey)}
        action={
          <Button variant="secondary" size="sm" onClick={onAction}>
            {t(actionKey)}
          </Button>
        }
      />
    </GlassCard>
  )
}

function PlanIllustration() {
  return (
    <svg viewBox="0 0 96 96" className="size-24" aria-hidden="true">
      <rect x="10" y="48" width="14" height="36" rx="4" className="fill-teal-500" />
      <rect x="30" y="34" width="14" height="50" rx="4" className="fill-teal-500" />
      <rect x="50" y="18" width="14" height="66" rx="4" className="fill-coral-600" />
      <rect x="70" y="42" width="14" height="42" rx="4" className="fill-teal-500" />
    </svg>
  )
}

function BalanceIllustration() {
  return (
    <svg viewBox="0 0 96 96" className="size-24" aria-hidden="true">
      <circle
        cx="48"
        cy="48"
        r="34"
        className="fill-none stroke-track"
        strokeWidth="8"
      />
      <circle
        cx="48"
        cy="48"
        r="34"
        className="fill-none stroke-teal-500"
        strokeWidth="8"
        strokeDasharray="140 214"
        strokeLinecap="round"
        transform="rotate(-90 48 48)"
      />
      <path
        d="M24 62c10-14 22-14 30 0s18 14 20-4"
        className="fill-none stroke-coral-600"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <circle cx="48" cy="48" r="4" className="fill-teal-500" />
    </svg>
  )
}

function SkillsIllustration() {
  const tiles = [
    { x: 8, y: 8, accent: true },
    { x: 38, y: 8, accent: false },
    { x: 68, y: 8, accent: false },
    { x: 8, y: 50, accent: false },
    { x: 38, y: 50, accent: true },
    { x: 68, y: 50, accent: false },
  ]

  return (
    <svg viewBox="0 0 96 96" className="size-24" aria-hidden="true">
      {tiles.map((tile) => (
        <rect
          key={`${tile.x}-${tile.y}`}
          x={tile.x}
          y={tile.y}
          width="20"
          height="20"
          rx="6"
          className={tile.accent ? 'fill-teal-500' : 'fill-teal-100'}
        />
      ))}
      <rect x="8" y="76" width="80" height="6" rx="3" className="fill-track" />
      <rect x="8" y="76" width="52" height="6" rx="3" className="fill-teal-500" />
    </svg>
  )
}

export function HomePage() {
  const { user } = useAuth()
  const { locale, t } = useI18n()
  const { navigate } = useRouter()
  const [animate] = useState(() => {
    try {
      return window.sessionStorage.getItem(DASHBOARD_INTRO_STORAGE_KEY) !== '1'
    } catch {
      return false
    }
  })

  useEffect(() => {
    if (!animate) {
      return
    }
    try {
      window.sessionStorage.setItem(DASHBOARD_INTRO_STORAGE_KEY, '1')
    } catch {
      return
    }
  }, [animate])

  const name = user?.displayName ?? ''
  const greeting = name
    ? t('dashboard.greeting', { name })
    : t('dashboard.greetingGuest')
  const coinValue = new Intl.NumberFormat(locale).format(0)

  const cards: Array<{
    titleKey: string
    descriptionKey: string
    actionKey: string
    path: string
    illustration: ReactNode
    offset?: boolean
  }> = [
    {
      titleKey: 'dashboard.plan',
      descriptionKey: 'dashboard.planDescription',
      actionKey: 'dashboard.openPlan',
      path: '/plan',
      illustration: <PlanIllustration />,
    },
    {
      titleKey: 'dashboard.balance',
      descriptionKey: 'dashboard.balanceDescription',
      actionKey: 'dashboard.openProgress',
      path: '/progress',
      illustration: <BalanceIllustration />,
      offset: true,
    },
    {
      titleKey: 'dashboard.skills',
      descriptionKey: 'dashboard.skillsDescription',
      actionKey: 'dashboard.openSubjects',
      path: '/subjects',
      illustration: <SkillsIllustration />,
    },
  ]

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <h1 className="type-h1 min-w-0 wrap-anywhere text-ink">{greeting}</h1>
        <div className="flex flex-wrap items-center gap-4">
          <div
            aria-label={t('dashboard.coins')}
            title={t('dashboard.coins')}
            className="flex min-h-11 items-center gap-2 rounded-pill bg-coin px-4 type-body-sm text-ink"
          >
            <Icon name="coins" size={20} />
            <span className="tabular">{coinValue}</span>
          </div>
          <div className="flex min-w-40 flex-1 flex-col gap-1 sm:flex-none">
            <span className="type-caption text-ink-2">
              {t('dashboard.tokens')}
            </span>
            <ProgressBar
              value={0}
              showValue={false}
              label={t('dashboard.tokens')}
            />
            <span className="type-caption text-ink-muted">
              {t('dashboard.tokensHint')}
            </span>
          </div>
        </div>
      </header>

      <div
        className={cn(
          'grid gap-6 md:grid-cols-2 lg:grid-cols-3',
          animate ? 'dashboard-intro' : '',
        )}
      >
        {cards.map((card) => (
          <div
            key={card.titleKey}
            className={card.offset ? 'lg:translate-y-6' : undefined}
          >
            <DashboardCard
              titleKey={card.titleKey}
              descriptionKey={card.descriptionKey}
              actionKey={card.actionKey}
              onAction={() => navigate(card.path)}
              illustration={card.illustration}
            />
          </div>
        ))}
      </div>
    </div>
  )
}

export { DashboardCard }
