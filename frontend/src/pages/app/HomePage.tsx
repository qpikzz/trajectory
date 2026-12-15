import { Component, type ErrorInfo, type ReactNode } from 'react'
import { useAuth } from '../../auth/useAuth'
import { DecorLayer } from '../../components/decor/DecorLayer'
import { TrajectoryArrow } from '../../components/illustrations/TrajectoryArrow'
import {
  Button,
  GlassCard,
  GlassLiteCard,
  Icon,
  Skeleton,
  type IconName,
} from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { Link } from '../../router/Link'
import type { ChatList, LlmUsage } from '../chat/chat-api'
import type { OnboardingSummary } from '../../onboarding/types'
import type { Profile } from '../profile/api'
import type { Subject } from '../schedule/api'
import { shiftDay } from '../schedule/dates'
import {
  DEFAULT_TIME_ZONE,
  daysBetween,
  formatClock,
  formatDay,
  formatShortDate,
  formatTime,
  formatWeekday,
  localClock,
  localDay,
  taskDone,
  type HomePlan,
  type HomeWeek,
  type StatsSummary,
  type PlanActual,
  type WalletBalance,
  type KnowledgeTopic,
  type LatestNote,
} from './home-api'
import { useHomeData, type QueryState } from './useHomeData'

const UNKNOWN = '—'
const UPCOMING_DEADLINE_DAYS = 14
const MAX_UPCOMING_DEADLINES = 3
const LOW_MASTERY = 0.6
const GRID_GAP = 'gap-8'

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

function isFailed(query: QueryState<unknown>) {
  return query.status === 'error' || query.status === 'unavailable'
}

function formatLongDate(day: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date(`${day}T12:00:00Z`))
}

function formatNumber(value: number, locale: string) {
  return new Intl.NumberFormat(locale).format(value)
}

function percentValue(value: number, locale: string) {
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(value)
}

interface DayOverview {
  tasks: HomePlan['tasks']
  overdue: HomeWeek['deadlines']
  upcoming: HomeWeek['deadlines']
  rests: HomePlan['rest_windows']
  subjectNames: Map<string, string>
  hasData: boolean
}

function buildDayOverview(
  plan: QueryState<HomePlan>,
  schedule: QueryState<HomeWeek>,
  subjects: QueryState<Subject[]>,
  today: string,
): DayOverview {
  const tasks = (plan.data?.tasks ?? []).filter((task) => task.date === today)
  const deadlines = schedule.data?.deadlines ?? []
  const deadlineLimit = shiftDay(today, UPCOMING_DEADLINE_DAYS)
  const overdue = deadlines.filter((item) => localDay(item.local_due_at) < today)
  const upcoming = deadlines
    .filter((item) => {
      const day = localDay(item.local_due_at)
      return day >= today && day <= deadlineLimit
    })
    .slice(0, MAX_UPCOMING_DEADLINES)
  const rests = (plan.data?.rest_windows ?? []).filter(
    (window) => window.date === today,
  )
  const subjectNames = new Map(
    (subjects.data ?? []).map((subject) => [subject.id, subject.name]),
  )

  return {
    tasks,
    overdue,
    upcoming,
    rests,
    subjectNames,
    hasData:
      tasks.length > 0 ||
      overdue.length > 0 ||
      upcoming.length > 0 ||
      rests.length > 0,
  }
}

function Greeting({
  name,
  dateLabel,
  summary,
}: {
  name: string
  dateLabel: string
  summary: { tasks?: number; deadlines?: number; rests?: number } | null
}) {
  const { t } = useI18n()
  const greeting = name
    ? t('dashboard.greeting', { name })
    : t('dashboard.greetingGuest')
  const parts =
    summary === null
      ? []
      : [
          summary.tasks === undefined
            ? null
            : t('dashboard.dayTasks', { count: summary.tasks }),
          summary.deadlines === undefined
            ? null
            : t('dashboard.dayDeadlines', { count: summary.deadlines }),
          summary.rests === undefined || summary.rests === 0
            ? null
            : t('dashboard.dayRest', { count: summary.rests }),
        ].filter((part): part is string => part !== null)

  return (
    <header className="edition-cover flex min-w-0 flex-col gap-2">
      <svg viewBox="0 0 360 160" aria-hidden="true" className="edition-map" fill="none">
        <g transform="translate(191,85) rotate(-23)" stroke="currentColor">
          {Array.from({ length: 10 }, (_, i) => (
            <ellipse key={i} rx={54 + i * 15} ry={23 + i * 9} opacity={0.45 - i * .033} />
          ))}
        </g>
        <path stroke="currentColor" strokeDasharray="2 6" d="M35 85H340M191 10V160" />
        <path stroke="currentColor" strokeWidth="2" pathLength={1} d="M0 129C122 127 119 84 191 85S285 47 308 24" />
        <circle cx="191" cy="85" r="5" fill="currentColor" />
        <circle cx="308" cy="24" r="5" fill="currentColor" />
        <circle cx="308" cy="24" r="11" stroke="currentColor" />
      </svg>
      <h1 className="type-h1 wrap-anywhere text-ink">{greeting}</h1>
      {dateLabel ? (
        <p className="type-body-sm text-ink-2">{dateLabel}</p>
      ) : null}
      {parts.length > 0 ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 type-body-sm text-ink-2">
          <span className="font-medium text-ink">{t('dashboard.dayLabel')}</span>
          {parts.map((part, index) => (
            <span key={part} className="flex items-center gap-x-3">
              {index > 0 ? <span aria-hidden="true">·</span> : null}
              <span>{part}</span>
            </span>
          ))}
        </p>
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

interface NextStepResult {
  step?: NextStep
  loading: boolean
  failed?: QueryState<unknown>
}

function nextStepFor(
  onboardingCompleted: boolean,
  subjects: QueryState<Subject[]>,
  schedule: QueryState<HomeWeek>,
  plan: QueryState<HomePlan>,
): NextStepResult {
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
  if (isFailed(subjects)) return { loading: false, failed: subjects }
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
  if (isFailed(schedule)) return { loading: false, failed: schedule }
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
  if (isFailed(plan)) return { loading: false, failed: plan }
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

  return { loading: false }
}

const checklistSteps = [
  'dashboard.nextStep.checklist.subjects',
  'dashboard.nextStep.checklist.schedule',
  'dashboard.nextStep.checklist.plan',
  'dashboard.nextStep.checklist.mentor',
] as const

function checklistIndexFor(step: NextStep) {
  if (step.titleKey === 'dashboard.nextStep.subjectsTitle') return 0
  if (step.titleKey === 'dashboard.nextStep.scheduleTitle') return 1
  if (step.titleKey === 'dashboard.nextStep.planTitle') return 2
  return -1
}

function NextStepCard({ step }: { step: NextStep }) {
  const { t } = useI18n()
  const currentIndex = checklistIndexFor(step)

  return (
    <GlassCard className="edition-next">
      <div className="edition-next-row">
        <div className="flex min-w-0 flex-col gap-3">
          <h2 className="edition-next-label">
            {t('dashboard.nextStep.title')}
          </h2>
          <div className="flex flex-col gap-1">
            <h3 className="type-title text-ink">{t(step.titleKey)}</h3>
            <p className="type-body-sm text-ink-2">{t(step.descriptionKey)}</p>
          </div>
          <div>
            <Link
              to={step.to}
              className="focus-ring motion-standard inline-flex min-h-11 items-center gap-2 rounded-sm bg-teal-500 px-4 type-button text-ink-on-teal hover:bg-primary-hover"
            >
              {t(step.actionKey)}
              <Icon name="chevronRight" size={16} />
            </Link>
          </div>
        </div>
        <ol
          aria-label={t('dashboard.nextStep.checklist.title')}
          className="edition-checklist"
        >
          {checklistSteps.map((labelKey, index) => {
            const state =
              currentIndex < 0
                ? 'ahead'
                : index < currentIndex
                  ? 'done'
                  : index === currentIndex
                    ? 'current'
                    : 'ahead'
            return (
              <li
                key={labelKey}
                aria-current={state === 'current' ? 'step' : undefined}
                data-state={state}
                className="flex items-center gap-3"
              >
                <span
                  className={cn(
                    'grid size-8 shrink-0 place-items-center rounded-pill type-caption tabular',
                    state === 'done' &&
                      'border border-green-500 bg-surface text-green-500',
                    state === 'current' &&
                      'border border-teal-500 bg-teal-500 text-ink-on-teal',
                    state === 'ahead' &&
                      'border border-border-subtle bg-surface text-ink-2',
                  )}
                >
                  {state === 'done' ? (
                    <Icon name="check" size={16} />
                  ) : (
                    index + 1
                  )}
                </span>
                <span
                  className={cn(
                    'type-body-sm',
                    state === 'current'
                      ? 'font-semibold text-ink'
                      : state === 'done'
                        ? 'text-ink'
                        : 'text-ink-2',
                  )}
                >
                  {t(labelKey)}
                </span>
              </li>
            )
          })}
        </ol>
      </div>
    </GlassCard>
  )
}

function DailySkeleton() {
  const { t } = useI18n()
  return (
    <GlassLiteCard className="flex h-full flex-col gap-4">
      <CardHeader title={t('dashboard.nextStep.title')} />
      <WidgetSkeleton label={t('dashboard.nextStep.title')} lines={3} />
    </GlassLiteCard>
  )
}

function TodayTasks({
  plan,
  overview,
  today,
  locale,
}: {
  plan: QueryState<HomePlan>
  overview: DayOverview
  today: string
  locale: string
}) {
  const { t } = useI18n()

  if (plan.status === 'loading') {
    return <WidgetSkeleton label={t('dashboard.today.tasks')} lines={2} />
  }
  if (isFailed(plan)) {
    return (
      <WidgetError
        compact
        message={t('dashboard.today.planError')}
        onRetry={plan.retry}
      />
    )
  }

  const timeZone = plan.data?.timezone ?? DEFAULT_TIME_ZONE
  const tasks = overview.tasks.filter((task) => task.date === today)

  if (tasks.length === 0) return null

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="type-body font-medium text-ink">
          {t('dashboard.today.tasks')}
        </h3>
        <span className="type-caption text-ink-2">
          {t('dashboard.today.taskCount', { count: tasks.length })}
        </span>
      </div>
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
                <p className="type-caption text-ink-2">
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
  overview,
  today,
  locale,
}: {
  schedule: QueryState<HomeWeek>
  overview: DayOverview
  today: string
  locale: string
}) {
  const { t } = useI18n()

  if (schedule.status === 'loading') {
    return <WidgetSkeleton label={t('dashboard.today.deadlines')} lines={2} />
  }
  if (isFailed(schedule)) {
    return (
      <WidgetError
        compact
        message={t('dashboard.today.scheduleError')}
        onRetry={schedule.retry}
      />
    )
  }

  if (overview.overdue.length === 0 && overview.upcoming.length === 0) {
    return null
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="type-body font-medium text-ink">
          {t('dashboard.today.deadlines')}
        </h3>
        {overview.upcoming.length > 0 ? (
          <span className="type-caption text-ink-2">
            {t('dashboard.today.deadlineCount', {
              count: overview.upcoming.length,
            })}
          </span>
        ) : null}
      </div>
      {overview.overdue.length > 0 ? (
        <p className="type-body-sm text-error">
          {t('dashboard.today.overdueCount', {
            count: overview.overdue.length,
          })}
        </p>
      ) : null}
      {overview.upcoming.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {overview.upcoming.map((item) => {
            const dueDay = localDay(item.local_due_at)
            const remaining = daysBetween(today, dueDay)
            const when =
              remaining === 0
                ? t('dashboard.today.dueToday')
                : remaining === 1
                  ? t('dashboard.today.dueTomorrow')
                  : t('dashboard.today.daysLeft', { count: remaining })
            return (
              <li
                key={item.id}
                className="flex flex-wrap items-baseline justify-between gap-2 rounded-sm border border-border-subtle p-3"
              >
                <span className="type-body-sm font-medium wrap-anywhere text-ink">
                  {item.title}
                </span>
                <span className="type-caption text-ink-2">
                  {overview.subjectNames.get(item.subject_id) ?? ''} ·{' '}
                  {formatDay(dueDay, locale)}, {localClock(item.local_due_at)} ·{' '}
                  {when}
                </span>
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}

function TodayRest({
  overview,
  plan,
  locale,
}: {
  overview: DayOverview
  plan: QueryState<HomePlan>
  locale: string
}) {
  const { t } = useI18n()

  if (overview.rests.length === 0 || plan.status !== 'ready') return null

  const timeZone = plan.data?.timezone ?? DEFAULT_TIME_ZONE

  return (
    <div className="flex flex-col gap-1">
      <h3 className="type-body font-medium text-ink">
        {t('dashboard.today.rest')}
      </h3>
      <ul className="flex flex-wrap gap-2">
        {overview.rests.map((window) => (
          <li
            key={`${window.start}-${window.end}`}
            className="rounded-pill bg-teal-100 px-3 py-1 type-caption tabular text-ink"
          >
            {formatClock(window.start, timeZone, locale)}–
            {formatClock(window.end, timeZone, locale)}
          </li>
        ))}
      </ul>
    </div>
  )
}

function TodayCard({
  plan,
  schedule,
  overview,
  today,
}: {
  plan: QueryState<HomePlan>
  schedule: QueryState<HomeWeek>
  overview: DayOverview
  today: string
}) {
  const { t, locale } = useI18n()

  if (isFailed(plan) && isFailed(schedule)) {
    return (
      <GlassLiteCard className="flex h-full flex-col gap-4">
        <CardHeader title={t('dashboard.today.title')} />
        <WidgetError
          message={t('dashboard.errorTitle')}
          onRetry={() => {
            plan.retry()
            schedule.retry()
          }}
        />
      </GlassLiteCard>
    )
  }

  return (
    <GlassLiteCard className="flex h-full flex-col gap-4">
      <div className="edition-today-title">
        <h2 className="type-h3 text-ink">{t('dashboard.today.title')}</h2>
        <div className="flex flex-wrap items-center gap-x-4">
          {overview.tasks.some((task) => !taskDone(task.status)) ? (
            <Link
              to="/plan"
              className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-sm bg-teal-500 px-4 type-button text-ink-on-teal hover:bg-primary-hover"
            >
              {t('dashboard.nextStep.planAction')}
              <Icon name="chevronRight" size={16} />
            </Link>
          ) : null}
          <Link
            to="/schedule"
            className="focus-ring inline-flex min-h-11 items-center rounded-xs type-body-sm text-teal-500 hover:underline"
          >
            {t('dashboard.today.openSchedule')}
          </Link>
        </div>
      </div>
      <div className="flex flex-col gap-4">
        <TodayTasks
          plan={plan}
          overview={overview}
          today={today}
          locale={locale}
        />
        <TodayDeadlines
          schedule={schedule}
          overview={overview}
          today={today}
          locale={locale}
        />
        <TodayRest overview={overview} plan={plan} locale={locale} />
      </div>
      <RetryAnnouncer
        active={
          (plan.refreshed && plan.status === 'ready') ||
          (schedule.refreshed && schedule.status === 'ready')
        }
      />
    </GlassLiteCard>
  )
}

function FreeDayCard() {
  const { t } = useI18n()

  return (
    <GlassLiteCard className="flex h-full flex-col gap-3">
      <CardHeader title={t('dashboard.freeDay.title')} />
      <p className="type-body-sm text-ink-2">
        {t('dashboard.freeDay.description')}
      </p>
      <div>
        <Link
          to="/chat"
          className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-sm border border-teal-500 px-4 type-button text-teal-500 hover:bg-teal-100"
        >
          {t('dashboard.freeDay.action')}
          <Icon name="chevronRight" size={16} />
        </Link>
      </div>
    </GlassLiteCard>
  )
}

const quickActions: Array<{
  icon: IconName
  labelKey: string
  hintKey: string
  to: string
  tileClass: string
  iconClass: string
}> = [
  {
    icon: 'chat',
    labelKey: 'dashboard.quick.chat',
    hintKey: 'dashboard.quick.chatHint',
    to: '/chat',
    tileClass: 'bg-teal-100',
    iconClass: 'text-teal-500',
  },
  {
    icon: 'notePlus',
    labelKey: 'dashboard.quick.note',
    hintKey: 'dashboard.quick.noteHint',
    to: '/storage?new=note',
    tileClass: 'bg-coral-100',
    iconClass: 'text-coral-700',
  },
  {
    icon: 'upload',
    labelKey: 'dashboard.quick.upload',
    hintKey: 'dashboard.quick.uploadHint',
    to: '/storage?upload=1',
    tileClass: 'bg-slate-100',
    iconClass: 'text-slate-700',
  },
  {
    icon: 'knowledgeCheck',
    labelKey: 'dashboard.quick.check',
    hintKey: 'dashboard.quick.checkHint',
    to: '/knowledge-check',
    tileClass: 'bg-bg-raised',
    iconClass: 'text-ink',
  },
]

function QuickActionsCard() {
  const { t } = useI18n()

  return (
    <div className="relative h-full">
      <DecorLayer
        shapes={[
          {
            kind: 'circle',
            tone: 'coral',
            size: 'lg',
            className: '-bottom-16 -right-16',
            keepMobile: true,
          },
          {
            kind: 'dots',
            className: 'right-4 top-4 h-24 w-32',
          },
        ]}
      />
      <GlassCard className="relative z-10 flex h-full flex-col gap-4 p-6 sm:p-8">
        <CardHeader title={t('dashboard.quick.title')} />
        <ul className="grid flex-1 grid-cols-2 gap-3">
          {quickActions.map((action) => (
            <li key={action.to} className="min-h-0">
              <Link
                to={action.to}
                aria-label={t(action.labelKey)}
                className={cn(
                  'edition-quick-action focus-ring motion-standard flex h-full min-h-24 flex-col justify-between gap-3 rounded-md p-4 type-body-sm text-ink hover:brightness-95',
                  action.tileClass,
                )}
              >
                <span className="grid size-12 place-items-center rounded-pill bg-surface">
                  <Icon
                    name={action.icon}
                    size={28}
                    className={action.iconClass}
                  />
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium">{t(action.labelKey)}</span>
                  <span className="type-caption text-ink-2">
                    {t(action.hintKey)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </GlassCard>
    </div>
  )
}

function MiniProfileCard({
  profile,
  summary,
  wallet,
}: {
  profile: QueryState<Profile>
  summary: QueryState<OnboardingSummary>
  wallet: QueryState<WalletBalance>
}) {
  const { user } = useAuth()
  const { t, locale } = useI18n()
  const loading = profile.status === 'loading' && summary.status === 'loading'
  const failed = isFailed(profile) && isFailed(summary)

  const name = profile.data?.display_name ?? user?.displayName ?? ''
  const username = profile.data?.username ?? user?.username ?? ''
  const avatar = profile.data?.avatar_id ?? 'avatar_1'
  const plan = profile.data?.plan ?? user?.plan ?? 'free'
  const goal =
    summary.data?.goal.status === 'defined' ? summary.data.goal.text : null
  const interests = (summary.data?.interests ?? []).filter(
    (interest) => interest.custom_text || interest.name_key,
  )
  const subjectLine = interests
    .map(
      (interest) =>
        interest.custom_text ||
        (interest.name_key ? t(interest.name_key) : ''),
    )
    .filter(Boolean)
    .join(' · ')
  const coins =
    wallet.status === 'ready' && wallet.data
      ? formatNumber(wallet.data.balance, locale)
      : null

  return (
    <GlassLiteCard className="relative flex h-full flex-col overflow-hidden rounded-xl p-0">
      <h2 className="sr-only">{t('dashboard.profile.title')}</h2>
      <div className="relative">
        <div aria-hidden="true" className="profile-banner" />
        <img
          src={`/avatars/${avatar}.svg`}
          alt=""
          width={72}
          height={72}
          className="profile-avatar absolute bottom-2 left-6 rounded-pill bg-surface object-cover sm:left-8"
        />
        <Link
          to="/profile"
          aria-label={t('dashboard.profile.open')}
          className="focus-ring motion-standard absolute top-4 right-4 inline-flex size-10 items-center justify-center rounded-pill border border-border bg-surface text-ink hover:border-teal-500 hover:text-teal-500 sm:right-6"
        >
          <Icon name="profile" size={20} />
        </Link>
      </div>
      <div className="relative z-10 flex flex-1 flex-col justify-between gap-4 px-6 pt-4 pb-6 sm:px-8 sm:pb-8">
        {failed ? (
          <WidgetError
            message={t('dashboard.errorTitle')}
            onRetry={() => {
              profile.retry()
              summary.retry()
              wallet.retry()
            }}
          />
        ) : loading ? (
          <WidgetSkeleton label={t('dashboard.profile.title')} lines={3} />
        ) : (
          <>
            <div className="min-w-0">
              <h3 className="type-h3 wrap-anywhere text-ink">
                {name || UNKNOWN}
              </h3>
              <p className="flex flex-wrap items-center gap-2 type-caption text-ink-2">
                <span className="wrap-anywhere">
                  {subjectLine || (username ? '@' + username : null)}
                </span>
                <span className="rounded-pill bg-teal-100 px-2.5 py-0.5 font-medium text-ink">
                  {t('dashboard.profile.plan.' + plan)}
                </span>
              </p>
            </div>
            <blockquote className="border-s-2 border-coral-500 ps-3">
              <p className="type-caption text-ink-2">
                {t('dashboard.profile.goal')}
              </p>
              <p className="type-title wrap-anywhere text-ink">
                {goal ?? t('dashboard.profile.noGoal')}
                {!goal ? (
                  <Link
                    to="/onboarding"
                    className="focus-ring ms-2 rounded-xs text-teal-500 underline-offset-4 hover:underline"
                  >
                    {t('dashboard.profile.setGoal')}
                  </Link>
                ) : null}
              </p>
            </blockquote>
            <div className="flex flex-wrap items-center gap-3">
              {coins !== null ? (
                <span className="inline-flex items-center gap-2 rounded-pill bg-bg-raised px-3 py-1.5 type-body-sm tabular text-ink">
                  <Icon name="coins" size={16} className="text-coin" />
                  <span className="sr-only">
                    {t('dashboard.profile.coins')}
                  </span>
                  {coins}
                </span>
              ) : null}
            </div>
          </>
        )}
      </div>
      <RetryAnnouncer
        active={
          (profile.refreshed && profile.status === 'ready') ||
          (summary.refreshed && summary.status === 'ready') ||
          (wallet.refreshed && wallet.status === 'ready')
        }
      />
    </GlassLiteCard>
  )
}

function WeekCells({
  actual,
  start,
  locale,
  ghost,
}: {
  actual: QueryState<PlanActual>
  start: string
  locale: string
  ghost: boolean
}) {
  const { t } = useI18n()
  const byDate = new Map((actual.data?.days ?? []).map((day) => [day.date, day]))
  const days = Array.from({ length: 7 }, (_, index) => shiftDay(start, index))

  return (
    <div className="flex h-10 items-end gap-1" role="list">
      {days.map((day) => {
        const entry = byDate.get(day)
        const planned = entry?.planned_minutes ?? 0
        const done = Math.min(entry?.reported_actual_minutes ?? 0, planned)
        const ratio = !ghost && planned > 0 ? done / planned : 0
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
            className="flex h-full min-w-0 flex-1 items-end overflow-hidden rounded-xs bg-track"
          >
            <span
              aria-hidden="true"
              className="w-full bg-teal-500"
              style={{ height: `${Math.max(ratio * 100, ratio > 0 ? 8 : 0)}%` }}
            />
          </div>
        )
      })}
    </div>
  )
}

function Ring({
  value,
  label,
  ghost,
  inner,
}: {
  value: number
  label: string
  ghost: boolean
  inner?: string
}) {
  const percent = Math.max(0, Math.min(1, value)) * 100
  return (
    <div
      role="img"
      aria-label={label}
      className="grid size-12 shrink-0 place-items-center rounded-pill"
      style={{
        background: ghost
          ? 'var(--track)'
          : `conic-gradient(var(--teal-500) ${percent}%, var(--track) 0)`,
      }}
    >
      <span className="grid size-9 place-items-center rounded-pill bg-bg-base type-caption tabular text-ink">
        {ghost ? UNKNOWN : inner}
      </span>
    </div>
  )
}

function StatTile({
  label,
  value,
  caption,
  loading,
  ghost,
  to,
  ghostTo,
  icon,
  iconClass,
  children,
}: {
  label: string
  value: string
  caption?: string
  loading: boolean
  ghost: boolean
  to: string
  ghostTo?: string
  icon: IconName
  iconClass: string
  children?: ReactNode
}) {
  const { t } = useI18n()

  return (
    <Link
      to={ghost && ghostTo ? ghostTo : to}
      className="edition-stat glass-lite focus-ring motion-standard flex h-full min-w-0 flex-col gap-3 p-6 hover:border-teal-500"
    >
      <span className="flex items-center gap-3">
        <span
          className={cn(
            'grid size-10 shrink-0 place-items-center rounded-pill bg-bg-raised',
            iconClass,
          )}
        >
          <Icon name={icon} size={20} />
        </span>
        <span className="type-caption text-ink-2">{label}</span>
      </span>
      {loading ? (
        <Skeleton className="h-8 w-20" label={label} />
      ) : (
        <span
          className={cn(
            'type-stat whitespace-nowrap tabular',
            ghost ? 'text-ink-2' : 'text-ink',
          )}
        >
          {value}
        </span>
      )}
      {children}
      {!loading && ghost ? (
        <span className="type-caption text-teal-500 underline-offset-4">
          {t('dashboard.stats.ghostActionLink')}
        </span>
      ) : null}
      {!loading && caption ? (
        <span className="type-caption text-ink-2">{caption}</span>
      ) : null}
    </Link>
  )
}

function StatsSection({
  stats,
  actual,
  usage,
  start,
}: {
  stats: QueryState<StatsSummary>
  actual: QueryState<PlanActual>
  usage: QueryState<LlmUsage>
  start: string
}) {
  const { t, locale } = useI18n()
  const summary = stats.data
  const summaryLoading = stats.status === 'loading'
  const allFailed = isFailed(stats) && isFailed(actual) && isFailed(usage)

  if (allFailed) {
    return (
      <section aria-labelledby="home-stats-title" className="flex flex-col gap-4">
        <div id="home-stats-title">
          <CardHeader
            title={t('dashboard.stats.title')}
            to="/progress"
            linkLabel={t('dashboard.stats.open')}
          />
        </div>
        <GlassLiteCard>
          <WidgetError
            message={t('dashboard.stats.summaryError')}
            onRetry={() => {
              stats.retry()
              actual.retry()
              usage.retry()
            }}
          />
        </GlassLiteCard>
      </section>
    )
  }

  const emptyProgress =
    !summaryLoading &&
    summary?.learning_streak_days == null &&
    summary?.weekly_completion == null &&
    !actual.data?.days?.some((day) => day.planned_minutes || day.reported_actual_minutes)

  const streak =
    summary?.learning_streak_days !== null &&
    summary?.learning_streak_days !== undefined
      ? formatNumber(summary.learning_streak_days, locale)
      : UNKNOWN
  const weekly =
    summary?.weekly_completion !== null &&
    summary?.weekly_completion !== undefined
      ? percentValue(summary.weekly_completion, locale)
      : UNKNOWN
  const mastery =
    summary?.mastery_average !== null && summary?.mastery_average !== undefined
      ? percentValue(summary.mastery_average, locale)
      : null
  const topicsCaption =
    summary?.assessed_topics !== null &&
    summary?.assessed_topics !== undefined &&
    summary?.total_topics !== null &&
    summary?.total_topics !== undefined
      ? t('dashboard.stats.topicsCovered', {
          assessed: formatNumber(summary.assessed_topics, locale),
          total: formatNumber(summary.total_topics, locale),
        })
      : null

  const tokensRemaining = usage.data?.tokens_remaining
  const tokensLimit = usage.data?.tokens_limit
  const ownKey = usage.data?.key_source === 'own'
  const tokensValue =
    usage.status === 'ready' && tokensRemaining !== null && tokensRemaining !== undefined
      ? formatNumber(tokensRemaining, locale)
      : usage.status === 'ready' && ownKey
        ? t('dashboard.stats.tokensUnlimited')
        : UNKNOWN
  const tokensGhost =
    !(usage.status === 'ready' && (tokensRemaining !== null && tokensRemaining !== undefined || ownKey))
  const tokensRatio =
    tokensRemaining !== null &&
    tokensRemaining !== undefined &&
    tokensLimit !== null &&
    tokensLimit !== undefined &&
    tokensLimit > 0
      ? tokensRemaining / tokensLimit
      : ownKey
        ? 1
        : 0
  const resetAt = usage.data?.reset_at ?? null
  const tokensCaption =
    resetAt && tokensLimit !== null && tokensLimit !== undefined
      ? t('dashboard.stats.tokensReset', {
          limit: formatNumber(tokensLimit, locale),
          time: `${formatShortDate(resetAt, locale)} ${formatTime(resetAt, locale)}`,
        })
      : tokensRemaining !== null &&
          tokensRemaining !== undefined &&
          tokensLimit !== null &&
          tokensLimit !== undefined
        ? t('dashboard.stats.tokensOf', {
            remaining: formatNumber(tokensRemaining, locale),
            limit: formatNumber(tokensLimit, locale),
          })
        : undefined

  return (
    <section aria-labelledby="home-stats-title" className="flex flex-col gap-4">
      <div id="home-stats-title">
        <CardHeader
          title={t('dashboard.stats.title')}
          to="/progress"
          linkLabel={t('dashboard.stats.open')}
        />
      </div>
      <div
        className={cn(
          'edition-metrics grid gap-4',
          emptyProgress
            ? 'sm:grid-cols-2'
            : mastery !== null
              ? 'sm:grid-cols-2 xl:grid-cols-4'
              : 'sm:grid-cols-3',
        )}
      >
        {emptyProgress ? (
          <GlassLiteCard className="edition-progress-empty">
            {stats.status === 'error' ? (
              <WidgetError
                message={t('dashboard.stats.summaryError')}
                onRetry={stats.retry}
              />
            ) : (
              <>
                <div className="min-w-0">
                  <div className="flex flex-wrap gap-x-5 gap-y-1 type-body-sm font-medium">
                    <span>{t('dashboard.stats.streak')} <span>{UNKNOWN}</span></span>
                    <span>{t('dashboard.stats.weekly')} <span>{UNKNOWN}</span></span>
                  </div>
                  <p className="mt-1 type-caption text-ink-2">
                    {t(stats.status === 'unavailable'
                      ? 'dashboard.stats.unavailable'
                      : 'dashboard.stats.ghostAction')}
                  </p>
                  <Link
                    to="/plan"
                    className="focus-ring inline-flex min-h-11 items-center gap-1 rounded-xs type-body-sm text-teal-500 hover:underline"
                  >
                    {t('dashboard.stats.ghostActionLink')}
                    <Icon name="chevronRight" size={16} />
                  </Link>
                </div>
                <TrajectoryArrow className="edition-progress-arrow" />
              </>
            )}
          </GlassLiteCard>
        ) : (
          <>
            <StatTile
              label={t('dashboard.stats.streak')}
              value={streak}
              loading={summaryLoading}
              ghost={!summaryLoading && summary?.learning_streak_days == null}
              to="/progress"
              ghostTo="/plan"
              icon="achievements"
              iconClass="text-ink"
            >
              <WeekCells
                actual={actual}
                start={start}
                locale={locale}
                ghost={!summaryLoading && summary?.learning_streak_days == null}
              />
            </StatTile>
            <StatTile
              label={t('dashboard.stats.weekly')}
              value={weekly}
              loading={summaryLoading}
              ghost={!summaryLoading && summary?.weekly_completion == null}
              to="/schedule"
              ghostTo="/plan"
              icon="progress"
              iconClass="text-teal-500"
            >
              <Ring
                value={summary?.weekly_completion ?? 0}
                label={t('dashboard.stats.weekAria', {
                  value: weekly,
                })}
                ghost={!summaryLoading && summary?.weekly_completion == null}
                inner={weekly}
              />
            </StatTile>
          </>
        )}
        <StatTile
          label={t('dashboard.stats.tokens')}
          value={tokensValue}
          caption={tokensCaption}
          loading={usage.status === 'loading'}
          ghost={tokensGhost}
          to="/plans"
          ghostTo="/plans"
          icon="coins"
          iconClass="text-teal-500"
        >
          <Ring
            value={tokensRatio}
            label={t('dashboard.stats.tokensAria', {
              remaining: formatNumber(tokensRemaining ?? 0, locale),
              limit: formatNumber(tokensLimit ?? 0, locale),
            })}
            ghost={tokensGhost}
          />
        </StatTile>
        {mastery !== null ? (
          <StatTile
            label={t('dashboard.stats.mastery')}
            value={mastery}
            loading={summaryLoading}
            ghost={false}
            to="/progress"
            icon="knowledgeCheck"
            iconClass="text-green-500"
          >
            <p className="type-caption text-ink-2">
              {topicsCaption ?? t('dashboard.insights.emptySkills')}
            </p>
          </StatTile>
        ) : null}
      </div>
      <RetryAnnouncer
        active={[stats, actual, usage].some(
          (query) => query.refreshed && query.status === 'ready',
        )}
      />
    </section>
  )
}

interface ContinueItem {
  key: string
  label: string
  title: string
  meta?: string
  to: string
  icon: IconName
  iconClass: string
  featured?: boolean
}

function ContinueSection({
  note,
  chats,
  knowledge,
  subjects,
}: {
  note: QueryState<LatestNote[]>
  chats: QueryState<ChatList>
  knowledge: QueryState<KnowledgeTopic[]>
  subjects: QueryState<Subject[]>
}) {
  const { t, locale } = useI18n()
  const allFailed = isFailed(note) && isFailed(chats) && isFailed(knowledge)
  const allLoading =
    note.status === 'loading' &&
    chats.status === 'loading' &&
    knowledge.status === 'loading'

  const items: ContinueItem[] = []
  const recentNotes =
    note.status === 'ready'
      ? [...(note.data ?? [])].sort((a, b) =>
          (b.updated_at ?? '').localeCompare(a.updated_at ?? ''),
        )
      : []
  recentNotes.forEach((recent, index) => {
    items.push({
      key: `note:${recent.id}`,
      label:
        index === 0
          ? t('dashboard.continue.lastNote')
          : t('dashboard.continue.note'),
      title: recent.title,
      meta: recent.updated_at
        ? t('dashboard.continue.updated', {
            date: formatShortDate(recent.updated_at, locale),
          })
        : undefined,
      to: `/notes/${recent.id}`,
      icon: 'notes',
      iconClass: 'bg-teal-100 text-teal-500',
      featured: index === 0,
    })
  })

  const chat = chats.status === 'ready' ? chats.data?.chats?.[0] : undefined
  if (chat) {
    items.push({
      key: 'chat',
      label: t('dashboard.continue.lastChat'),
      title: chat.name || (chat.name_key ? t(chat.name_key) : UNKNOWN),
      to: `/chat?chat=${encodeURIComponent(chat.id)}`,
      icon: 'chat',
      iconClass: 'bg-slate-100 text-slate-700',
    })
  }

  const subjectNames = new Map(
    (subjects.data ?? []).map((subject) => [subject.id, subject.name]),
  )
  const lowMastery = (knowledge.data ?? [])
    .filter(
      (topic): topic is KnowledgeTopic & { mastery: number } =>
        topic.mastery !== null && topic.mastery < LOW_MASTERY,
    )
    .sort((a, b) => a.mastery - b.mastery)[0]
  if (lowMastery) {
    items.push({
      key: 'knowledge',
      label: t('dashboard.continue.lowMastery'),
      title: lowMastery.name,
      meta: subjectNames.get(lowMastery.subject_id),
      to: `/knowledge-check?topic=${encodeURIComponent(lowMastery.topic_id)}`,
      icon: 'knowledgeCheck',
      iconClass: 'bg-warning-100 text-warning',
    })
  }

  if (allLoading) {
    return (
      <section aria-labelledby="home-continue-title">
        <GlassCard className="flex flex-col gap-4">
          <div id="home-continue-title">
            <CardHeader title={t('dashboard.continue.title')} />
          </div>
          <WidgetSkeleton label={t('dashboard.continue.title')} lines={2} />
        </GlassCard>
      </section>
    )
  }

  if (allFailed) {
    return (
      <section aria-labelledby="home-continue-title">
        <GlassCard className="flex flex-col gap-4">
          <div id="home-continue-title">
            <CardHeader title={t('dashboard.continue.title')} />
          </div>
          <WidgetError
            message={t('dashboard.errorTitle')}
            onRetry={() => {
              note.retry()
              chats.retry()
              knowledge.retry()
            }}
          />
        </GlassCard>
      </section>
    )
  }

  if (items.length === 0) return null

  return (
    <section aria-labelledby="home-continue-title">
      <div className="relative overflow-hidden rounded-lg">
        <DecorLayer
          shapes={[
            {
              kind: 'circle',
              tone: 'coral',
              size: 'lg',
              className: '-right-24 top-10',
            },
          ]}
        />
        <GlassCard className="relative z-10 flex flex-col gap-4 p-6">
          <div id="home-continue-title">
            <CardHeader title={t('dashboard.continue.title')} />
          </div>
          <ul className="continue-grid m-0 list-none p-0">
            {items.map((item) => (
              <li
                key={item.key}
                className={cn(
                  'flex min-h-40 flex-col gap-3 rounded-md bg-surface p-4',
                  item.featured && 'border border-teal-500',
                )}
              >
                <span className="flex items-center gap-2 type-caption text-ink-2">
                  <span
                    className={cn(
                      'grid size-10 place-items-center rounded-pill',
                      item.iconClass,
                    )}
                  >
                    <Icon name={item.icon} size={20} />
                  </span>
                  {item.label}
                </span>
                <span className="type-body font-medium wrap-anywhere text-ink">
                  {item.title}
                </span>
                {item.meta ? (
                  <span className="type-caption text-ink-2">{item.meta}</span>
                ) : null}
                <Link
                  to={item.to}
                  className="focus-ring motion-standard mt-auto inline-flex min-h-11 w-fit items-center gap-2 rounded-sm bg-teal-500 px-4 type-button text-ink-on-teal hover:bg-primary-hover"
                >
                  {t('dashboard.continue.open')}
                  <Icon name="chevronRight" size={16} />
                </Link>
              </li>
            ))}
          </ul>
        </GlassCard>
      </div>
      <RetryAnnouncer
        active={
          (note.refreshed && note.status === 'ready') ||
          (chats.refreshed && chats.status === 'ready') ||
          (knowledge.refreshed && knowledge.status === 'ready')
        }
      />
    </section>
  )
}

function InsightsSection({
  plan,
  stats,
  subjects,
}: {
  plan: QueryState<HomePlan>
  stats: QueryState<StatsSummary>
  subjects: QueryState<Subject[]>
}) {
  const { t, locale } = useI18n()
  const plannedMinutes = (plan.data?.tasks ?? []).reduce(
    (sum, task) => sum + task.estimated_minutes,
    0,
  )
  const doneMinutes = (plan.data?.tasks ?? []).reduce(
    (sum, task) => sum + (taskDone(task.status) ? task.estimated_minutes : 0),
    0,
  )
  const planRatio = plannedMinutes > 0 ? doneMinutes / plannedMinutes : null
  const balance = stats.data?.reported_rest_adherence ?? null
  const mastery = stats.data?.mastery_average ?? null
  const subjectCount =
    subjects.status === 'ready' ? subjects.data?.length ?? 0 : null

  if (planRatio === null && balance === null && mastery === null) {
    return null
  }

  return (
    <section aria-labelledby="home-insights-title" className="flex flex-col gap-4">
      <div id="home-insights-title">
        <CardHeader title={t('dashboard.insights.title')} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <GlassLiteCard className="flex flex-col gap-2">
          <h3 className="type-caption text-ink-2">{t('dashboard.insights.plan')}</h3>
          <span className="type-stat tabular text-ink">
            {planRatio === null ? UNKNOWN : percentValue(planRatio, locale)}
          </span>
          <p className="type-body-sm text-ink-2">
            {planRatio === null
              ? t('dashboard.insights.emptyPlan')
              : t('dashboard.insights.planCaption', {
                  done: formatNumber(doneMinutes, locale),
                  planned: formatNumber(plannedMinutes, locale),
                })}
          </p>
        </GlassLiteCard>
        <GlassLiteCard className="flex flex-col gap-2">
          <h3 className="type-caption text-ink-2">
            {t('dashboard.insights.balance')}
          </h3>
          <span className="type-stat tabular text-ink">
            {balance === null ? UNKNOWN : percentValue(balance, locale)}
          </span>
          <p className="type-body-sm text-ink-2">
            {balance === null
              ? t('dashboard.insights.emptyBalance')
              : t('dashboard.insights.balanceCaption', {
                  value: percentValue(balance, locale),
                })}
          </p>
        </GlassLiteCard>
        <GlassLiteCard className="flex flex-col gap-2">
          <h3 className="type-caption text-ink-2">
            {t('dashboard.insights.skills')}
          </h3>
          <span className="type-stat tabular text-ink">
            {mastery === null ? UNKNOWN : percentValue(mastery, locale)}
          </span>
          <p className="type-body-sm text-ink-2">
            {mastery === null
              ? t('dashboard.insights.emptySkills')
              : t('dashboard.insights.skillsCaption', {
                  value: percentValue(mastery, locale),
                })}
          </p>
          {subjectCount !== null ? (
            <p className="type-caption text-ink-2">
              {t('dashboard.insights.subjects')}: {formatNumber(subjectCount, locale)}
            </p>
          ) : null}
        </GlassLiteCard>
      </div>
    </section>
  )
}

export function HomePage() {
  const { user } = useAuth()
  const { t, locale } = useI18n()
  const data = useHomeData()
  const name = data.profile.data?.display_name ?? user?.displayName ?? ''
  const overview = buildDayOverview(
    data.plan,
    data.schedule,
    data.subjects,
    data.today,
  )
  const nextStep = nextStepFor(
    user?.onboardingCompleted ?? false,
    data.subjects,
    data.schedule,
    data.plan,
  )

  const showToday =
    !nextStep.step && !nextStep.loading && overview.hasData
  const summary = showToday
    ? {
        tasks:
          data.plan.status === 'ready' ? overview.tasks.length : undefined,
        deadlines:
          data.schedule.status === 'ready'
            ? overview.overdue.length + overview.upcoming.length
            : undefined,
        rests:
          data.plan.status === 'ready' ? overview.rests.length : undefined,
      }
    : null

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

  let daily: ReactNode
  if (nextStep.loading) {
    daily = <DailySkeleton />
  } else if (nextStep.step) {
    daily = <NextStepCard step={nextStep.step} />
  } else if (nextStep.failed && !overview.hasData) {
    daily = (
      <GlassLiteCard className="flex h-full flex-col gap-4">
        <CardHeader title={t('dashboard.nextStep.title')} />
        <WidgetError
          message={t('dashboard.errorTitle')}
          onRetry={() => nextStep.failed?.retry()}
        />
      </GlassLiteCard>
    )
  } else if (showToday) {
    daily = (
      <TodayCard
        plan={data.plan}
        schedule={data.schedule}
        overview={overview}
        today={data.today}
      />
    )
  } else {
    daily = <FreeDayCard />
  }

  return (
    <div className="relative isolate overflow-x-clip">
      <DecorLayer
        shapes={[
          {
            kind: 'dots',
            className: 'right-0 top-0 h-28 w-48',
          },
          {
            kind: 'circle',
            tone: 'slate',
            size: 'sm',
            className: '-left-20 bottom-10',
          },
        ]}
      />
      <div className={cn('edition-home relative z-10 flex flex-col', GRID_GAP)}>
        <Greeting
          name={name}
          dateLabel={formatLongDate(data.today, locale)}
          summary={summary}
        />

        <div className="edition-daily">
          {boundary(
            'daily',
            () => {
              data.subjects.retry()
              data.schedule.retry()
              data.plan.retry()
            },
            daily,
          )}
        </div>

        <div className="edition-tools">
          <div>
            {boundary('quick', () => undefined, <QuickActionsCard />)}
          </div>
          <div>
            {boundary(
              'profile',
              () => {
                data.profile.retry()
                data.summary.retry()
                data.wallet.retry()
              },
              <MiniProfileCard
                profile={data.profile}
                summary={data.summary}
                wallet={data.wallet}
              />,
            )}
          </div>
        </div>

        {boundary(
          'stats',
          () => {
            data.stats.retry()
            data.actual.retry()
            data.usage.retry()
          },
          <StatsSection
            stats={data.stats}
            actual={data.actual}
            usage={data.usage}
            start={data.week.start}
          />,
        )}

        {boundary(
          'continue',
          () => {
            data.note.retry()
            data.chats.retry()
            data.knowledge.retry()
          },
          <ContinueSection
            note={data.note}
            chats={data.chats}
            knowledge={data.knowledge}
            subjects={data.subjects}
          />,
        )}

        {boundary(
          'insights',
          () => {
            data.plan.retry()
            data.stats.retry()
            data.subjects.retry()
          },
          <InsightsSection
            plan={data.plan}
            stats={data.stats}
            subjects={data.subjects}
          />,
        )}
      </div>
    </div>
  )
}

export { WidgetBoundary, NextStepCard, TodayCard, StatsSection, ContinueSection, MiniProfileCard }
