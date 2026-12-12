import { Component, type ErrorInfo, type ReactNode } from 'react'
import { useAuth } from '../../auth/useAuth'
import {
  Button,
  Card,
  GlassCard,
  Icon,
  Skeleton,
  type IconName,
} from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { Link } from '../../router/Link'
import { shiftDay } from '../schedule/dates'
import {
  DEFAULT_TIME_ZONE,
  formatClock,
  formatDay,
  formatWeekday,
  localClock,
  localDay,
  taskDone,
  type HomePlan,
  type HomeWeek,
} from './home-api'
import { useHomeData, type QueryState } from './useHomeData'

const UNKNOWN = '—'
const UPCOMING_DEADLINE_DAYS = 14
const MAX_UPCOMING_DEADLINES = 3

interface WidgetBoundaryProps {
  title: string
  message: string
  retryLabel: string
  onRetry: () => void
  children: ReactNode
}

interface WidgetBoundaryState {
  hasError: boolean
}

class WidgetBoundary extends Component<WidgetBoundaryProps, WidgetBoundaryState> {
  state: WidgetBoundaryState = { hasError: false }

  static getDerivedStateFromError(): WidgetBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Home widget error', error.message, info.componentStack)
  }

  reset = () => {
    this.props.onRetry()
    this.setState({ hasError: false })
  }

  render() {
    if (this.state.hasError) {
      return (
        <div role="alert" className="flex flex-col items-start gap-3">
          <h3 className="type-title text-ink">{this.props.title}</h3>
          <p className="type-body-sm text-ink-2">{this.props.message}</p>
          <Button variant="secondary" size="sm" onClick={this.reset}>
            {this.props.retryLabel}
          </Button>
        </div>
      )
    }
    return this.props.children
  }
}

function CardHeader({
  title,
  to,
  linkLabel,
}: {
  title: string
  to?: string
  linkLabel?: string
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="type-h3 text-ink">{title}</h2>
      {to && linkLabel ? (
        <Link
          to={to}
          className="focus-ring rounded-xs type-body-sm text-teal-500 underline-offset-4 hover:underline"
        >
          {linkLabel}
        </Link>
      ) : null}
    </div>
  )
}

function WidgetSkeleton({ label, lines = 3 }: { label: string; lines?: number }) {
  return (
    <div className="flex flex-col gap-3" aria-busy="true">
      <Skeleton className="h-5 w-2/5" label={label} />
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton
          key={index}
          className={index === lines - 1 ? 'h-4 w-3/5' : 'h-4 w-full'}
          label={label}
        />
      ))}
    </div>
  )
}

function WidgetError({
  message,
  onRetry,
  compact = false,
}: {
  message: string
  onRetry: () => void
  compact?: boolean
}) {
  const { t } = useI18n()
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-wrap items-center gap-3',
        compact ? 'type-body-sm' : 'flex-col items-start',
      )}
    >
      <p className="type-body-sm text-ink-2">{message}</p>
      <Button variant="secondary" size="sm" onClick={onRetry}>
        {t('common.actions.retry')}
      </Button>
    </div>
  )
}

function RetryAnnouncer({ active }: { active: boolean }) {
  const { t } = useI18n()
  return (
    <span role="status" aria-live="polite" className="sr-only">
      {active ? t('dashboard.a11y.retrySuccess') : ''}
    </span>
  )
}

function isReady(query: QueryState<unknown>) {
  return query.status === 'ready'
}

function Greeting({
  name,
  showSummary,
}: {
  name: string
  showSummary: boolean
}) {
  const { t } = useI18n()
  const greeting = name
    ? t('dashboard.greeting', { name })
    : t('dashboard.greetingGuest')

  return (
    <header className="flex min-w-0 flex-col gap-2">
      <h1 className="type-h1 wrap-anywhere text-ink">{greeting}</h1>
      {showSummary ? (
        <p className="type-body-sm text-ink-2">{t('dashboard.daySummary')}</p>
      ) : null}
    </header>
  )
}

interface NextStep {
  titleKey: string
  descriptionKey: string
  actionKey: string
  to: string
}

function nextStepFor(
  onboardingCompleted: boolean,
  subjects: QueryState<unknown[]>,
  schedule: QueryState<HomeWeek>,
  plan: QueryState<HomePlan>,
): { step?: NextStep; loading: boolean; failed?: QueryState<unknown> } {
  if (!onboardingCompleted) {
    return {
      loading: false,
      step: {
        titleKey: 'dashboard.nextStep.onboardingTitle',
        descriptionKey: 'dashboard.nextStep.onboardingDescription',
        actionKey: 'dashboard.nextStep.onboardingAction',
        to: '/onboarding',
      },
    }
  }

  if (subjects.status === 'loading') return { loading: true }
  if (subjects.status === 'error') return { loading: false, failed: subjects }
  if (subjects.data && subjects.data.length === 0) {
    return {
      loading: false,
      step: {
        titleKey: 'dashboard.nextStep.subjectsTitle',
        descriptionKey: 'dashboard.nextStep.subjectsDescription',
        actionKey: 'dashboard.nextStep.subjectsAction',
        to: '/subjects',
      },
    }
  }

  if (schedule.status === 'loading') return { loading: true }
  if (schedule.status === 'error') return { loading: false, failed: schedule }
  if (
    schedule.data &&
    (schedule.data.semesters.length === 0 || schedule.data.patterns.length === 0)
  ) {
    return {
      loading: false,
      step: {
        titleKey: 'dashboard.nextStep.scheduleTitle',
        descriptionKey: 'dashboard.nextStep.scheduleDescription',
        actionKey: 'dashboard.nextStep.scheduleAction',
        to: '/schedule',
      },
    }
  }

  if (plan.status === 'loading') return { loading: true }
  if (plan.status === 'error') return { loading: false, failed: plan }
  if (plan.data && plan.data.tasks.length === 0) {
    return {
      loading: false,
      step: {
        titleKey: 'dashboard.nextStep.planTitle',
        descriptionKey: 'dashboard.nextStep.planDescription',
        actionKey: 'dashboard.nextStep.planAction',
        to: '/plan',
      },
    }
  }

  return {
    loading: false,
    step: {
      titleKey: 'dashboard.nextStep.chatTitle',
      descriptionKey: 'dashboard.nextStep.chatDescription',
      actionKey: 'dashboard.nextStep.chatAction',
      to: '/chat',
    },
  }
}

function NextStepCard({
  onboardingCompleted,
  subjects,
  schedule,
  plan,
}: {
  onboardingCompleted: boolean
  subjects: QueryState<unknown[]>
  schedule: QueryState<HomeWeek>
  plan: QueryState<HomePlan>
}) {
  const { t } = useI18n()
  const result = nextStepFor(onboardingCompleted, subjects, schedule, plan)
  const retry = () => result.failed?.retry()

  return (
    <Card className="flex h-full flex-col gap-4 border border-border-subtle">
      <CardHeader title={t('dashboard.nextStep.title')} />
      {result.loading ? (
        <WidgetSkeleton label={t('dashboard.nextStep.title')} lines={2} />
      ) : result.failed ? (
        <WidgetError
          message={t('dashboard.errorTitle')}
          onRetry={() => retry()}
        />
      ) : result.step ? (
        <>
          <div className="flex flex-col gap-1">
            <h3 className="type-title text-ink">{t(result.step.titleKey)}</h3>
            <p className="type-body-sm text-ink-2">
              {t(result.step.descriptionKey)}
            </p>
          </div>
          <div>
            <Link
              to={result.step.to}
              className="focus-ring motion-standard inline-flex min-h-11 items-center gap-2 rounded-sm bg-teal-500 px-4 type-button text-ink-on-teal hover:bg-primary-hover"
            >
              {t(result.step.actionKey)}
              <Icon name="chevronRight" size={16} />
            </Link>
          </div>
        </>
      ) : null}
      <RetryAnnouncer
        active={
          subjects.refreshed && subjects.status === 'ready' ||
          schedule.refreshed && schedule.status === 'ready' ||
          plan.refreshed && plan.status === 'ready'
        }
      />
    </Card>
  )
}

function TodayTasks({
  plan,
  today,
  locale,
}: {
  plan: QueryState<HomePlan>
  today: string
  locale: string
}) {
  const { t } = useI18n()

  if (plan.status === 'loading') {
    return <WidgetSkeleton label={t('dashboard.today.tasks')} lines={2} />
  }
  if (plan.status === 'error') {
    return (
      <WidgetError
        compact
        message={t('dashboard.today.planError')}
        onRetry={plan.retry}
      />
    )
  }

  const timeZone = plan.data?.timezone ?? DEFAULT_TIME_ZONE
  const tasks = (plan.data?.tasks ?? []).filter((task) => task.date === today)

  if (tasks.length === 0) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p className="type-body-sm text-ink-2">{t('dashboard.today.noTasks')}</p>
        <Link
          to="/plan"
          className="focus-ring rounded-xs type-body-sm text-teal-500 underline-offset-4 hover:underline"
        >
          {t('dashboard.today.openPlan')}
        </Link>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="type-caption text-ink-muted">
        {t('dashboard.today.taskCount', { count: tasks.length })}
      </p>
      <ul className="flex flex-col gap-2">
        {tasks.map((task) => {
          const done = taskDone(task.status)
          return (
            <li
              key={task.id}
              className="flex items-start gap-3 rounded-sm border border-border-subtle bg-bg-raised p-3"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'mt-1.5 size-2.5 shrink-0 rounded-pill',
                  done ? 'bg-teal-500' : 'bg-coral-500',
                )}
              />
              <div className="min-w-0 flex-1">
                <p className="type-body-sm font-medium wrap-anywhere text-ink">
                  {task.title}
                </p>
                <p className="type-caption text-ink-muted">
                  {task.subject_name} ·{' '}
                  {formatClock(task.starts_at, timeZone, locale)}–
                  {formatClock(task.ends_at, timeZone, locale)} ·{' '}
                  {t('dashboard.today.minutes', {
                    count: task.estimated_minutes,
                  })}
                </p>
              </div>
              <span className="shrink-0 type-caption text-ink-2">
                {done
                  ? t('dashboard.today.statusDone')
                  : t('dashboard.today.statusTodo')}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function TodayDeadlines({
  schedule,
  subjects,
  today,
  locale,
}: {
  schedule: QueryState<HomeWeek>
  subjects: QueryState<unknown[]>
  today: string
  locale: string
}) {
  const { t } = useI18n()

  if (schedule.status === 'loading') {
    return <WidgetSkeleton label={t('dashboard.today.deadlines')} lines={2} />
  }
  if (schedule.status === 'error') {
    return (
      <WidgetError
        compact
        message={t('dashboard.today.scheduleError')}
        onRetry={schedule.retry}
      />
    )
  }

  const names = new Map(
    (subjects.data as { id: string; name: string }[] | null)?.map((subject) => [
      subject.id,
      subject.name,
    ]) ?? [],
  )
  const limit = shiftDay(today, UPCOMING_DEADLINE_DAYS)
  const deadlines = schedule.data?.deadlines ?? []
  const overdue = deadlines.filter((item) => localDay(item.local_due_at) < today)
  const upcoming = deadlines
    .filter((item) => {
      const day = localDay(item.local_due_at)
      return day >= today && day <= limit
    })
    .slice(0, MAX_UPCOMING_DEADLINES)

  return (
    <div className="flex flex-col gap-2">
      {overdue.length > 0 ? (
        <p className="type-body-sm text-error">
          {t('dashboard.today.overdueCount', { count: overdue.length })}
        </p>
      ) : null}
      {upcoming.length === 0 ? (
        <p className="type-body-sm text-ink-2">
          {t('dashboard.today.noDeadlines')}
        </p>
      ) : (
        <>
          <p className="type-caption text-ink-muted">
            {t('dashboard.today.deadlineCount', { count: upcoming.length })}
          </p>
          <ul className="flex flex-col gap-2">
            {upcoming.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-baseline justify-between gap-2 rounded-sm border border-border-subtle p-3"
              >
                <span className="type-body-sm font-medium wrap-anywhere text-ink">
                  {item.title}
                </span>
                <span className="type-caption text-ink-muted">
                  {names.get(item.subject_id) ?? ''} ·{' '}
                  {formatDay(localDay(item.local_due_at), locale)},{' '}
                  {localClock(item.local_due_at)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function TodayRest({
  plan,
  today,
  locale,
}: {
  plan: QueryState<HomePlan>
  today: string
  locale: string
}) {
  const { t } = useI18n()

  if (plan.status === 'loading' || plan.status === 'error') {
    return null
  }

  const timeZone = plan.data?.timezone ?? DEFAULT_TIME_ZONE
  const rests = (plan.data?.rest_windows ?? []).filter(
    (window) => window.date === today,
  )

  return (
    <div className="flex flex-col gap-1">
      <h3 className="type-body-sm font-medium text-ink">
        {t('dashboard.today.rest')}
      </h3>
      {rests.length === 0 ? (
        <p className="type-body-sm text-ink-2">{t('dashboard.today.noRest')}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {rests.map((window) => (
            <li
              key={`${window.start}-${window.end}`}
              className="rounded-pill bg-teal-100 px-3 py-1 type-caption tabular text-ink"
            >
              {formatClock(window.start, timeZone, locale)}–
              {formatClock(window.end, timeZone, locale)}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function TodayCard({
  plan,
  schedule,
  subjects,
  today,
}: {
  plan: QueryState<HomePlan>
  schedule: QueryState<HomeWeek>
  subjects: QueryState<unknown[]>
  today: string
}) {
  const { t, locale } = useI18n()

  if (plan.status === 'error' && schedule.status === 'error') {
    return (
      <Card className="flex h-full flex-col gap-4 border border-border-subtle">
        <CardHeader title={t('dashboard.today.title')} />
        <WidgetError
          message={t('dashboard.errorTitle')}
          onRetry={() => {
            plan.retry()
            schedule.retry()
          }}
        />
      </Card>
    )
  }

  const loading =
    plan.status === 'loading' &&
    schedule.status === 'loading' &&
    subjects.status === 'loading'

  return (
    <Card className="flex h-full flex-col gap-4 border border-border-subtle">
      <CardHeader
        title={t('dashboard.today.title')}
        to="/schedule"
        linkLabel={t('dashboard.today.openSchedule')}
      />
      {loading ? (
        <WidgetSkeleton label={t('dashboard.today.title')} lines={4} />
      ) : (
        <>
          <section className="flex flex-col gap-2">
            <h3 className="type-body-sm font-medium text-ink">
              {t('dashboard.today.tasks')}
            </h3>
            <TodayTasks plan={plan} today={today} locale={locale} />
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="type-body-sm font-medium text-ink">
              {t('dashboard.today.deadlines')}
            </h3>
            <TodayDeadlines
              schedule={schedule}
              subjects={subjects}
              today={today}
              locale={locale}
            />
          </section>
          <TodayRest plan={plan} today={today} locale={locale} />
        </>
      )}
      <RetryAnnouncer
        active={
          plan.refreshed && plan.status === 'ready' ||
          schedule.refreshed && schedule.status === 'ready'
        }
      />
    </Card>
  )
}

const quickActions: Array<{ icon: IconName; labelKey: string; to: string }> = [
  { icon: 'chat', labelKey: 'dashboard.quick.chat', to: '/chat' },
  { icon: 'notePlus', labelKey: 'dashboard.quick.note', to: '/storage?new=note' },
  { icon: 'upload', labelKey: 'dashboard.quick.upload', to: '/storage?upload=1' },
  {
    icon: 'knowledgeCheck',
    labelKey: 'dashboard.quick.check',
    to: '/knowledge-check',
  },
]

function QuickActionsCard() {
  const { t } = useI18n()

  return (
    <Card className="flex h-full flex-col gap-3 border border-border-subtle">
      <CardHeader title={t('dashboard.quick.title')} />
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
        {quickActions.map((action) => (
          <li key={action.to}>
            <Link
              to={action.to}
              className="focus-ring motion-standard flex min-h-11 items-center gap-3 rounded-sm border border-border-subtle bg-bg-raised px-3 py-2 type-body-sm text-ink hover:bg-teal-100"
            >
              <Icon name={action.icon} size={20} className="text-teal-500" />
              <span>{t(action.labelKey)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function percentValue(value: number, locale: string) {
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(value)
}

function StatValue({
  label,
  value,
  loading,
}: {
  label: string
  value: string
  loading: boolean
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="type-caption text-ink-muted">{label}</span>
      {loading ? (
        <Skeleton className="h-7 w-16" label={label} />
      ) : (
        <span className="type-stat tabular text-ink">{value}</span>
      )}
    </div>
  )
}

function WeekBars({
  actual,
  start,
  locale,
}: {
  actual: QueryState<{ days: { date: string; planned_minutes: number; reported_actual_minutes: number | null }[] }>
  start: string
  locale: string
}) {
  const { t } = useI18n()

  if (actual.status === 'loading') {
    return <WidgetSkeleton label={t('dashboard.stats.chartLabel')} lines={2} />
  }
  if (actual.status !== 'ready') {
    return (
      <p className="type-body-sm text-ink-2">
        {t('dashboard.stats.chartEmpty')}
      </p>
    )
  }

  const byDate = new Map((actual.data?.days ?? []).map((day) => [day.date, day]))
  const days = Array.from({ length: 7 }, (_, index) => shiftDay(start, index))
  const hasData = days.some((day) => (byDate.get(day)?.planned_minutes ?? 0) > 0)

  if (!hasData) {
    return (
      <p className="type-body-sm text-ink-2">
        {t('dashboard.stats.chartEmpty')}
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex h-24 items-end gap-2" role="list">
        {days.map((day) => {
          const entry = byDate.get(day)
          const planned = entry?.planned_minutes ?? 0
          const done = Math.min(entry?.reported_actual_minutes ?? 0, planned)
          const ratio = planned > 0 ? done / planned : 0
          const weekday = formatWeekday(day, locale)
          return (
            <div
              key={day}
              role="listitem"
              aria-label={t('dashboard.stats.daySummary', {
                day: weekday,
                done: Math.round(done),
                planned,
              })}
              className="flex min-w-0 flex-1 flex-col justify-end"
            >
              <div className="flex h-20 flex-col justify-end overflow-hidden rounded-xs bg-track">
                {planned > 0 ? (
                  <>
                    <div
                      aria-hidden="true"
                      className="bg-coral-500"
                      style={{ height: `${(1 - ratio) * 100}%` }}
                    />
                    <div
                      aria-hidden="true"
                      className="bg-teal-500"
                      style={{ height: `${ratio * 100}%` }}
                    />
                  </>
                ) : null}
              </div>
              <span className="mt-1 truncate type-caption text-ink-muted">
                {weekday}
              </span>
            </div>
          )
        })}
      </div>
      <div className="flex flex-wrap gap-3 type-caption text-ink-2">
        <span className="flex items-center gap-1">
          <span aria-hidden="true" className="size-2 rounded-pill bg-teal-500" />
          {t('dashboard.stats.done')}
        </span>
        <span className="flex items-center gap-1">
          <span aria-hidden="true" className="size-2 rounded-pill bg-coral-500" />
          {t('dashboard.stats.remaining')}
        </span>
      </div>
    </div>
  )
}

function StatsCard({
  stats,
  actual,
  usage,
  start,
}: {
  stats: QueryState<{
    weekly_completion: number | null
    learning_streak_days: number | null
    mastery_average: number | null
    assessed_topics: number | null
    total_topics: number | null
  }>
  actual: QueryState<{
    days: {
      date: string
      planned_minutes: number
      reported_actual_minutes: number | null
    }[]
  }>
  usage: QueryState<{
    tokens_remaining: number | null
    tokens_limit: number | null
    key_source?: 'system' | 'own' | null
  }>
  start: string
}) {
  const { t, locale } = useI18n()
  const queries = [stats, actual, usage]
  const allLoading = queries.every((query) => query.status === 'loading')
  const allFailed = queries.every(
    (query) => query.status === 'error' || query.status === 'unavailable',
  )

  if (allFailed) {
    return (
      <GlassCard className="flex h-full flex-col gap-4">
        <CardHeader
          title={t('dashboard.stats.title')}
          to="/progress"
          linkLabel={t('dashboard.stats.open')}
        />
        <WidgetError
          message={t('dashboard.errorTitle')}
          onRetry={() => queries.forEach((query) => query.retry())}
        />
      </GlassCard>
    )
  }

  const summary = stats.data
  const summaryLoading = stats.status === 'loading'
  const streak =
    summary?.learning_streak_days === null || summary?.learning_streak_days === undefined
      ? UNKNOWN
      : new Intl.NumberFormat(locale).format(summary.learning_streak_days)
  const weekly =
    summary?.weekly_completion === null || summary?.weekly_completion === undefined
      ? UNKNOWN
      : percentValue(summary.weekly_completion, locale)
  const coverage =
    summary?.assessed_topics !== null &&
    summary?.assessed_topics !== undefined &&
    summary?.total_topics
      ? percentValue(summary.assessed_topics / summary.total_topics, locale)
      : summary?.mastery_average !== null && summary?.mastery_average !== undefined
        ? percentValue(summary.mastery_average, locale)
        : UNKNOWN

  let tokens = UNKNOWN
  if (usage.status === 'ready') {
    const remaining = usage.data?.tokens_remaining
    const limit = usage.data?.tokens_limit
    const number = new Intl.NumberFormat(locale)
    if (remaining !== null && remaining !== undefined) {
      tokens =
        limit !== null && limit !== undefined
          ? t('dashboard.stats.tokensOf', {
              remaining: number.format(remaining),
              limit: number.format(limit),
            })
          : number.format(remaining)
    } else if (usage.data?.key_source === 'own') {
      tokens = t('dashboard.stats.tokensUnlimited')
    }
  }

  return (
    <GlassCard className="flex h-full flex-col gap-4">
      <CardHeader
        title={t('dashboard.stats.title')}
        to="/progress"
        linkLabel={t('dashboard.stats.open')}
      />
      {allLoading ? (
        <WidgetSkeleton label={t('dashboard.stats.title')} lines={3} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <StatValue
              label={t('dashboard.stats.streak')}
              value={streak}
              loading={summaryLoading}
            />
            <StatValue
              label={t('dashboard.stats.weekly')}
              value={weekly}
              loading={summaryLoading}
            />
            <StatValue
              label={t('dashboard.stats.mastery')}
              value={coverage}
              loading={summaryLoading}
            />
            <StatValue
              label={t('dashboard.stats.tokens')}
              value={tokens}
              loading={usage.status === 'loading'}
            />
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="type-body-sm font-medium text-ink">
              {t('dashboard.stats.chartLabel')}
            </h3>
            <WeekBars actual={actual} start={start} locale={locale} />
          </div>
          {stats.status === 'error' && usage.status === 'error' ? (
            <WidgetError
              compact
              message={t('dashboard.stats.summaryError')}
              onRetry={() => {
                stats.retry()
                usage.retry()
              }}
            />
          ) : null}
        </>
      )}
      <RetryAnnouncer
        active={queries.some(
          (query) => query.refreshed && query.status === 'ready',
        )}
      />
    </GlassCard>
  )
}

function ContinueCard({
  note,
  chats,
}: {
  note: QueryState<{ id: string; title: string } | null>
  chats: QueryState<unknown>
}) {
  const { t } = useI18n()
  const loading = note.status === 'loading' && chats.status === 'loading'
  const failed =
    (note.status === 'error' || note.status === 'unavailable') &&
    (chats.status === 'error' || chats.status === 'unavailable')
  const latest = note.status === 'ready' ? note.data : null
  const chatReady = chats.status === 'ready'

  return (
    <Card className="flex h-full flex-col gap-4 border border-border-subtle">
      <CardHeader title={t('dashboard.continue.title')} />
      {loading ? (
        <WidgetSkeleton label={t('dashboard.continue.title')} lines={2} />
      ) : failed ? (
        <WidgetError
          message={t('dashboard.errorTitle')}
          onRetry={() => {
            note.retry()
            chats.retry()
          }}
        />
      ) : latest ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <span className="type-caption text-ink-muted">
              {t('dashboard.continue.lastNote')}
            </span>
            <span className="type-body font-medium wrap-anywhere text-ink">
              {latest.title}
            </span>
          </div>
          <Link
            to={`/notes/${latest.id}`}
            className="focus-ring inline-flex min-h-11 items-center gap-2 self-start rounded-sm border border-teal-500 px-4 type-button text-teal-500 hover:bg-teal-100"
          >
            {t('dashboard.continue.open')}
            <Icon name="chevronRight" size={16} />
          </Link>
        </div>
      ) : chatReady ? (
        <div className="flex flex-col gap-3">
          <span className="type-body-sm text-ink-2">
            {t('dashboard.continue.mentorChat')}
          </span>
          <Link
            to="/chat"
            className="focus-ring inline-flex min-h-11 items-center gap-2 self-start rounded-sm border border-teal-500 px-4 type-button text-teal-500 hover:bg-teal-100"
          >
            {t('dashboard.continue.startChat')}
            <Icon name="chevronRight" size={16} />
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="type-body-sm text-ink-2">
            {t('dashboard.continue.empty')}
          </p>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/storage?new=note"
              className="focus-ring inline-flex min-h-11 items-center rounded-sm border border-teal-500 px-4 type-button text-teal-500 hover:bg-teal-100"
            >
              {t('dashboard.continue.createNote')}
            </Link>
            <Link
              to="/chat"
              className="focus-ring inline-flex min-h-11 items-center rounded-sm border border-teal-500 px-4 type-button text-teal-500 hover:bg-teal-100"
            >
              {t('dashboard.continue.startChat')}
            </Link>
          </div>
        </div>
      )}
      <RetryAnnouncer
        active={
          note.refreshed && note.status === 'ready' ||
          chats.refreshed && chats.status === 'ready'
        }
      />
    </Card>
  )
}

function MiniProfileCard({
  profile,
  summary,
}: {
  profile: QueryState<{
    display_name: string
    username: string
    avatar_id: string
    plan: 'free' | 'plus' | 'pro'
  }>
  summary: QueryState<{
    goal: { status: 'defined' | 'undefined'; text: string | null }
    interests: { name_key: string | null; is_primary: boolean; custom_text?: string | null }[]
  }>
}) {
  const { user } = useAuth()
  const { t } = useI18n()
  const loading = profile.status === 'loading' && summary.status === 'loading'
  const failed =
    (profile.status === 'error' || profile.status === 'unavailable') &&
    (summary.status === 'error' || summary.status === 'unavailable')

  if (failed) {
    return (
      <Card className="flex h-full flex-col gap-4 border border-border-subtle">
        <CardHeader title={t('dashboard.profile.title')} />
        <WidgetError
          message={t('dashboard.errorTitle')}
          onRetry={() => {
            profile.retry()
            summary.retry()
          }}
        />
      </Card>
    )
  }

  const name = profile.data?.display_name ?? user?.displayName ?? ''
  const username = profile.data?.username ?? user?.username ?? ''
  const avatar = profile.data?.avatar_id ?? 'avatar_1'
  const plan = profile.data?.plan ?? user?.plan ?? 'free'
  const goal =
    summary.data?.goal.status === 'defined' ? summary.data.goal.text : null
  const interests = summary.data?.interests ?? []
  const primary =
    interests.find((interest) => interest.is_primary) ?? interests[0] ?? null
  const interestName = primary
    ? primary.custom_text || (primary.name_key ? t(primary.name_key) : null)
    : null

  return (
    <Card className="flex h-full flex-col gap-4 border border-border-subtle">
      <CardHeader
        title={t('dashboard.profile.title')}
        to="/profile"
        linkLabel={t('dashboard.profile.open')}
      />
      {loading ? (
        <WidgetSkeleton label={t('dashboard.profile.title')} lines={3} />
      ) : (
        <>
          <div className="flex items-center gap-3">
            <img
              src={`/avatars/${avatar}.svg`}
              alt=""
              width={56}
              height={56}
              className="size-14 rounded-full"
            />
            <div className="flex min-w-0 flex-col gap-1">
              <span className="type-title wrap-anywhere text-ink">{name}</span>
              <div className="flex flex-wrap items-center gap-2">
                {username ? (
                  <span className="type-caption text-ink-muted">
                    {'@' + username}
                  </span>
                ) : null}
                <span className="rounded-pill bg-teal-100 px-3 py-1 type-caption font-medium text-ink">
                  {t('dashboard.profile.plan.' + plan)}
                </span>
              </div>
            </div>
          </div>
          <dl className="flex flex-col gap-2">
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="type-caption text-ink-muted">
                {t('dashboard.profile.goal')}
              </dt>
              <dd className="type-body-sm wrap-anywhere text-ink">
                {goal ?? t('dashboard.profile.noGoal')}
              </dd>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="type-caption text-ink-muted">
                {t('dashboard.profile.interest')}
              </dt>
              <dd className="type-body-sm wrap-anywhere text-ink">
                {interestName ?? t('dashboard.profile.noInterest')}
              </dd>
            </div>
          </dl>
        </>
      )}
      <RetryAnnouncer
        active={
          profile.refreshed && profile.status === 'ready' ||
          summary.refreshed && summary.status === 'ready'
        }
      />
    </Card>
  )
}

export function HomePage() {
  const { user } = useAuth()
  const { t } = useI18n()
  const data = useHomeData()
  const name = data.profile.data?.display_name ?? user?.displayName ?? ''
  const showSummary = [
    data.profile,
    data.summary,
    data.stats,
    data.plan,
    data.schedule,
    data.note,
    data.chats,
  ].some(isReady)

  const boundary = (key: string, onRetry: () => void, children: ReactNode) => (
    <WidgetBoundary
      key={key}
      title={t('dashboard.errorTitle')}
      message={t('dashboard.errorDescription')}
      retryLabel={t('common.actions.retry')}
      onRetry={onRetry}
    >
      {children}
    </WidgetBoundary>
  )

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-12">
      <div className="md:col-span-2 lg:col-span-8 lg:col-start-1 lg:row-start-1">
        <Greeting name={name} showSummary={showSummary} />
      </div>

      <div className="md:order-1 md:col-span-2 lg:order-none lg:col-span-8 lg:col-start-1 lg:row-start-2">
        {boundary(
          'next-step',
          () => {
            data.subjects.retry()
            data.schedule.retry()
            data.plan.retry()
          },
          <NextStepCard
            onboardingCompleted={user?.onboardingCompleted ?? false}
            subjects={data.subjects}
            schedule={data.schedule}
            plan={data.plan}
          />,
        )}
      </div>

      <div className="md:order-2 lg:col-span-8 lg:col-start-1 lg:row-start-3">
        {boundary(
          'today',
          () => {
            data.plan.retry()
            data.schedule.retry()
          },
          <TodayCard
            plan={data.plan}
            schedule={data.schedule}
            subjects={data.subjects}
            today={data.today}
          />,
        )}
      </div>

      <div className="md:order-4 md:col-span-2 lg:order-none lg:col-span-4 lg:col-start-9 lg:row-start-1">
        {boundary('quick', () => undefined, <QuickActionsCard />)}
      </div>

      <div className="md:order-5 lg:col-span-8 lg:col-start-1 lg:row-start-4">
        {boundary(
          'stats',
          () => {
            data.stats.retry()
            data.actual.retry()
            data.usage.retry()
          },
          <StatsCard
            stats={data.stats}
            actual={data.actual}
            usage={data.usage}
            start={data.week.start}
          />,
        )}
      </div>

      <div className="md:order-6 lg:col-span-4 lg:col-start-9 lg:row-start-4">
        {boundary(
          'continue',
          () => {
            data.note.retry()
            data.chats.retry()
          },
          <ContinueCard note={data.note} chats={data.chats} />,
        )}
      </div>

      <div className="md:order-3 lg:col-span-4 lg:col-start-9 lg:row-start-3">
        {boundary(
          'profile',
          () => {
            data.profile.retry()
            data.summary.retry()
          },
          <MiniProfileCard profile={data.profile} summary={data.summary} />,
        )}
      </div>
    </div>
  )
}

export { WidgetBoundary, NextStepCard, TodayCard, StatsCard, ContinueCard, MiniProfileCard }
