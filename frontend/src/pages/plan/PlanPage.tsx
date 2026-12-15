import { useEffect, useState, type ReactNode } from 'react'
import {
  Button, Card, Chip, EmptyState, Icon, Input, Modal, Skeleton,
  type IconName,
} from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { ApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import { Link } from '../../router/Link'
import {
  monday, monthEnd, monthStart, shiftDay, shiftMonth, todayInBrowser,
} from '../schedule/dates'
import {
  completeCheck, completeTask, confirmPlan, fromZonedInput, generatePlan,
  loadCheckSession, loadMonth, loadPlan, planError, rejectPlan,
  requestMiniCheck, rollbackTask, submitCheckAnswers, toZonedInput,
  updateTask,
  type CheckAnswer, type CheckCompleteResult, type CheckQuestion, type CheckSession,
  type MonthPlan, type Plan, type Proposal, type RestWindow, type Snapshot,
  type Task, type TaskPatch,
} from './api'

type View = 'week' | 'month'

const KIND_ICON: Record<string, IconName> = {
  study: 'subjects',
  practice: 'flask',
  review: 'progress',
  check: 'knowledgeCheck',
  rest: 'moon',
}

const KIND_TONE: Record<string, string> = {
  study: 'bg-teal-100 text-teal-500',
  practice: 'bg-slate-100 text-slate-700',
  review: 'border border-purple-500 text-purple-500',
  check: 'bg-warning-100 text-warning',
  rest: 'bg-coral-100 text-coral-700',
}

const STATUS_TONE: Record<string, string> = {
  todo: 'bg-slate-100 text-slate-700',
  done: 'bg-teal-100 text-teal-500',
  confirmed: 'bg-success-100 text-ink',
  skipped: 'bg-bg-raised text-ink-2',
  moved: 'bg-coral-100 text-coral-700',
}

const STATUS_ICON: Record<string, IconName> = {
  done: 'check',
  confirmed: 'check',
  skipped: 'close',
  moved: 'move',
}

function statusLabel(t: (key: string) => string, status: string) {
  return ['todo', 'done', 'confirmed', 'skipped', 'moved'].includes(status)
    ? t('plan.status.' + status)
    : status
}

function kindLabel(t: (key: string) => string, kind: string) {
  return ['study', 'practice', 'review', 'check', 'rest'].includes(kind)
    ? t('plan.kind.' + kind)
    : kind
}

function sourceLabel(t: (key: string) => string, source?: string) {
  return source === 'system' || source === 'agent' || source === 'user'
    ? t('plan.source.' + source)
    : ''
}

function isUnavailable(error: unknown) {
  return error instanceof ApiError && (
    error.code === 'PLAN_MASTERY_CHECK_REQUIRED'
    || error.code === 'KNOWLEDGE_SESSION_UNAVAILABLE'
    || error.code === 'KNOWLEDGE_SOURCE_REQUIRED'
    || error.code === 'LLM_UNAVAILABLE'
    || error.status === 404
    || error.status === 503
  )
}

function Badge({ children, tone, icon }: { children: ReactNode; tone: string; icon?: IconName }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-pill px-2 py-0.5 type-caption font-medium', tone)}>
      {icon ? <Icon name={icon} size={16} /> : null}
      {children}
    </span>
  )
}

interface TaskActions {
  busy: boolean
  onPin: (task: Task) => void
  onDone: (task: Task) => void
  onSkip: (task: Task) => void
  onMove: (task: Task) => void
  onActual: (task: Task) => void
  onRollback: (task: Task) => void
}

function PlanTaskCard({
  task, timezone, compact = false, actions,
}: { task: Task; timezone: string; compact?: boolean; actions: TaskActions }) {
  const { t, locale } = useI18n()
  const showTime = new Intl.DateTimeFormat(locale, {
    hour: '2-digit', minute: '2-digit', hour12: false, timeZone: timezone,
  })
  const showDue = new Intl.DateTimeFormat(locale, {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: timezone,
  })
  const showDate = new Intl.DateTimeFormat(locale, {
    day: 'numeric', month: 'short', timeZone: timezone,
  })
  const title = task.title ?? task.subject_name ?? t('plan.untitled')
  const status = task.status ?? 'todo'
  const kind = task.kind ?? 'study'
  const finished = status === 'done' || status === 'confirmed'
  const overdue = !finished && status !== 'skipped' && Date.parse(task.ends_at) < Date.now()
  const actual = task.actual_minutes
  const actionName = (action: string) => t('plan.actionsFor', { title: action + ' — ' + title })

  return (
    <article
      className={cn(
        'space-y-2 rounded-sm border bg-surface p-3',
        task.is_pinned ? 'border-teal-500' : 'border-border',
      )}
      aria-label={title}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={KIND_TONE[kind] ?? 'bg-bg-raised text-ink-2'} icon={KIND_ICON[kind] ?? 'plan'}>
              {kindLabel(t, kind)}
            </Badge>
            {task.is_pinned ? <Badge tone="bg-teal-100 text-teal-500" icon="lock">{t('plan.pinned')}</Badge> : null}
            <Badge tone={STATUS_TONE[status] ?? 'bg-bg-raised text-ink-2'} icon={STATUS_ICON[status]}>
              {statusLabel(t, status)}
            </Badge>
            {overdue ? <Badge tone="bg-error-100 text-error" icon="clock">{t('plan.overdue')}</Badge> : null}
          </div>
          <h4 className="break-words type-body font-medium text-ink">{title}</h4>
          {task.subject_name && task.subject_name !== title ? (
            <p className="break-words type-caption text-ink-2">{task.subject_name}</p>
          ) : null}
          {task.topic_id ? (
            <p className="break-all type-caption text-ink-2">{t('plan.topic', { id: task.topic_id })}</p>
          ) : null}
        </div>
        <div className="text-right type-caption text-ink-2">
          {compact ? <p className="tabular">{showDate.format(new Date(task.starts_at))}</p> : null}
          <p className="tabular">{showTime.format(new Date(task.starts_at))}–{showTime.format(new Date(task.ends_at))}</p>
          <p>{t('plan.minutes', { value: task.estimated_minutes })}</p>
          {actual !== null && actual !== undefined ? (
            <p className="text-ink">{t('plan.actual', { value: actual })}</p>
          ) : null}
        </div>
      </div>
      {!compact ? (
        <p className="flex flex-wrap gap-x-3 gap-y-1 type-caption text-ink-2">
          {task.source ? <span>{t('plan.sourceLabel')}: {sourceLabel(t, task.source)}</span> : null}
          {task.due_at ? <span>{t('plan.due', { value: showDue.format(new Date(task.due_at)) })}</span> : null}
          {task.is_pinned ? <span>{t('plan.pinnedProtection')}</span> : null}
        </p>
      ) : null}
      <div role="group" aria-label={actionName(t('plan.actions'))} className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          variant="ghost"
          disabled={actions.busy}
          aria-label={actionName(task.is_pinned ? t('plan.action.unpin') : t('plan.action.pin'))}
          onClick={() => actions.onPin(task)}
        >
          {task.is_pinned ? t('plan.action.unpin') : t('plan.action.pin')}
        </Button>
        {kind === 'rest' ? (
          !finished ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={actions.busy}
              aria-label={actionName(t('plan.action.restDone'))}
              onClick={() => actions.onDone(task)}
            >
              {t('plan.action.restDone')}
            </Button>
          ) : null
        ) : (
          <>
            {!finished ? (
              <Button
                size="sm"
                variant="primary"
                disabled={actions.busy}
                aria-label={actionName(t('plan.action.done'))}
                onClick={() => actions.onDone(task)}
              >
                {t('plan.action.done')}
              </Button>
            ) : null}
            {status === 'todo' ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={actions.busy}
                aria-label={actionName(t('plan.action.skip'))}
                onClick={() => actions.onSkip(task)}
              >
                {t('plan.action.skip')}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              disabled={actions.busy}
              aria-label={actionName(t('plan.action.move'))}
              onClick={() => actions.onMove(task)}
            >
              {t('plan.action.move')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={actions.busy}
              aria-label={actionName(t('plan.action.actual'))}
              onClick={() => actions.onActual(task)}
            >
              {t('plan.action.actual')}
            </Button>
          </>
        )}
        {task.source === 'agent' ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={actions.busy}
            aria-label={actionName(t('plan.action.rollback'))}
            onClick={() => actions.onRollback(task)}
          >
            {t('plan.action.rollback')}
          </Button>
        ) : null}
      </div>
    </article>
  )
}

function RestWindowIndicator({ windows, timezone }: { windows: RestWindow[]; timezone: string }) {
  const { t, locale } = useI18n()
  if (!windows.length) return null
  const showTime = new Intl.DateTimeFormat(locale, {
    hour: '2-digit', minute: '2-digit', hour12: false, timeZone: timezone,
  })
  const showDay = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' })
  return (
    <Card className="space-y-2 border border-border">
      <h2 className="type-h3 text-ink">{t('plan.rest.title')}</h2>
      <ul className="flex flex-wrap gap-2">
        {windows.map((window) => (
          <li key={window.date + window.start} className="rounded-pill bg-bg-raised px-3 py-1 type-caption text-ink-2">
            {showDay.format(new Date(window.date + 'T12:00:00Z'))} ·{' '}
            {t('plan.rest.window', {
              start: showTime.format(new Date(window.start)),
              end: showTime.format(new Date(window.end)),
            })}
          </li>
        ))}
      </ul>
    </Card>
  )
}

function WeekBoard({ start, snapshot, actions }: { start: string; snapshot: Snapshot; actions: TaskActions }) {
  const { t, locale } = useI18n()
  const days = Array.from({ length: 7 }, (_, index) => shiftDay(start, index))
  const showDay = new Intl.DateTimeFormat(locale, {
    weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC',
  })
  const timezone = snapshot.timezone || 'UTC'
  return (
    <div className="space-y-3">
      {snapshot.daily_max_minutes !== undefined ? (
        <p className="type-body-sm text-ink-2">
          {t('plan.week.capacity', {
            value: snapshot.daily_max_minutes,
            pause: snapshot.break_minutes ?? 0,
          })}
        </p>
      ) : null}
      <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {days.map((day) => {
          const tasks = snapshot.tasks
            .filter((task) => task.date === day)
            .sort((left, right) => left.starts_at.localeCompare(right.starts_at))
          const total = tasks.reduce((sum, task) => sum + task.estimated_minutes, 0)
          return (
            <li key={day}>
              <Card className="study-panel study-plan-day h-full space-y-3 border border-border">
                <header className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="type-h3 text-ink">{showDay.format(new Date(day + 'T00:00:00Z'))}</h3>
                  <span className="type-caption text-ink-2">
                    {day === snapshot.light_day
                      ? t('plan.backlog.lightDay', { value: snapshot.light_day_max_minutes ?? 0 })
                      : t('plan.week.dayTotal', { value: total })}
                  </span>
                </header>
                {tasks.length ? (
                  <ul className="space-y-2">
                    {tasks.map((task) => (
                      <li key={task.id}>
                        <PlanTaskCard task={task} timezone={timezone} actions={actions} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="type-body-sm text-ink-2">{t('plan.week.dayEmpty')}</p>
                )}
              </Card>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function MonthBoard({
  month, actions,
}: { month: MonthPlan; actions: TaskActions }) {
  const { t, locale } = useI18n()
  const timezone = month.timezone || 'UTC'
  const showDay = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' })
  const start = monthStart(month.tasks[0]?.date ?? todayInBrowser())
  const end = monthEnd(start)
  const weeks: string[] = []
  let cursor = monday(start)
  while (cursor <= end) {
    weeks.push(cursor)
    cursor = shiftDay(cursor, 7)
  }
  return (
    <div className="space-y-3">
      {weeks.map((weekStart) => {
        const weekEnd = shiftDay(weekStart, 6)
        const tasks = month.tasks
          .filter((task) => task.date >= weekStart && task.date <= weekEnd)
          .sort((left, right) => left.starts_at.localeCompare(right.starts_at))
        const budgets = month.week_budgets.filter((budget) => budget.week_start === weekStart)
        const total = tasks.reduce((sum, task) => sum + task.estimated_minutes, 0)
        return (
          <Card key={weekStart} className="space-y-3 border border-border">
            <header className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="type-h3 text-ink">
                {showDay.format(new Date(weekStart + 'T12:00:00Z'))} –{' '}
                {showDay.format(new Date(weekEnd + 'T12:00:00Z'))}
              </h2>
              <span className="type-caption text-ink-2">{t('plan.month.total', { value: total })}</span>
            </header>
            <div className="space-y-1">
              <p className="type-caption font-medium text-ink-2">{t('plan.month.budget')}</p>
              {budgets.length ? (
                <ul className="flex flex-wrap gap-2">
                  {budgets.map((budget) => {
                    const subject = tasks.find((task) => task.subject_id === budget.subject_id)?.subject_name
                    return (
                      <li
                        key={weekStart + budget.subject_id}
                        className="rounded-pill bg-bg-raised px-3 py-1 type-caption text-ink-2"
                      >
                        {subject ?? budget.subject_id} · {t('plan.minutes', { value: budget.budget_minutes })}
                      </li>
                    )
                  })}
                </ul>
              ) : <p className="type-caption text-ink-2">{t('plan.month.noBudget')}</p>}
            </div>
            {tasks.length ? (
              <ul className="space-y-2">
                {tasks.map((task) => (
                  <li key={task.id}>
                    <PlanTaskCard task={task} timezone={timezone} compact actions={actions} />
                  </li>
                ))}
              </ul>
            ) : <p className="type-body-sm text-ink-2">{t('plan.week.dayEmpty')}</p>}
          </Card>
        )
      })}
    </div>
  )
}

function OverloadPanel({ snapshot }: { snapshot: Snapshot }) {
  const { t } = useI18n()
  const pinned = snapshot.tasks.some((task) => task.is_pinned)
  const warnings = snapshot.warnings ?? []
  if (!snapshot.unscheduled_tasks.length && !warnings.length && !pinned) return null
  const reason = (value?: string) => {
    if (!value || value === 'PLAN_OVER_CAPACITY') return t('plan.backlog.overCapacity')
    return value
  }
  return (
    <Card className="space-y-2 border border-border">
      <h2 className="type-h3 text-ink">{t('plan.backlog.title')}</h2>
      {pinned ? <p className="type-caption text-ink-2">{t('plan.backlog.pinnedNote')}</p> : null}
      {warnings.length ? (
        <ul className="flex flex-wrap gap-2">
          {warnings.map((warning) => (
            <li key={warning} className="rounded-pill bg-warning-100 px-3 py-1 type-caption text-warning">
              {warning === 'PLAN_OVER_CAPACITY' ? t('plan.proposal.overCapacity') : warning}
            </li>
          ))}
        </ul>
      ) : null}
      {snapshot.unscheduled_tasks.length ? (
        <ul className="divide-y divide-border">
          {snapshot.unscheduled_tasks.map((item) => (
            <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
              <div className="min-w-0">
                <p className="break-words type-body text-ink">{item.title ?? item.subject_name ?? t('plan.untitled')}</p>
                <p className="type-caption text-ink-2">{reason(item.reason)}</p>
              </div>
              <p className="type-caption text-ink-2">{t('plan.minutes', { value: item.estimated_minutes })}</p>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="type-caption text-ink-2">{t('plan.backlog.hint')}</p>
      {snapshot.daily_max_minutes !== undefined ? (
        <p className="type-caption text-ink-2">{t('plan.backlog.capacity', { value: snapshot.daily_max_minutes })}</p>
      ) : null}
    </Card>
  )
}

function ProposalReview({
  draft, busy, onConfirm, onReject,
}: { draft: Proposal; busy: boolean; onConfirm: () => void; onReject: () => void }) {
  const { t } = useI18n()
  const warnings = draft.warnings ?? []
  return (
    <Card className="space-y-3 border border-border">
      <h2 className="type-h3 text-ink">{t('plan.proposal.title')}</h2>
      <p className="type-body-sm text-ink-2">
        {t('plan.proposal.changes', {
          added: draft.diff.add.length,
          updated: draft.diff.update.length,
          removed: draft.diff.remove.length,
        })}
      </p>
      <div className="grid gap-3 md:grid-cols-3">
        <section className="space-y-1">
          <h3 className="type-body-sm font-medium text-ink">{t('plan.proposal.added')}</h3>
          {draft.diff.add.length ? (
            <ul className="space-y-1 type-caption text-ink-2">
              {draft.diff.add.map((task) => (
                <li key={task.id} className="break-words">
                  {task.title ?? task.subject_name ?? t('plan.untitled')} · {t('plan.minutes', { value: task.estimated_minutes })}
                </li>
              ))}
            </ul>
          ) : <p className="type-caption text-ink-2">{t('plan.proposal.none')}</p>}
        </section>
        <section className="space-y-1">
          <h3 className="type-body-sm font-medium text-ink">{t('plan.proposal.updated')}</h3>
          {draft.diff.update.length ? (
            <ul className="space-y-1 type-caption text-ink-2">
              {draft.diff.update.map((task) => (
                <li key={task.id} className="break-words">
                  {task.title ?? task.subject_name ?? t('plan.untitled')} · {t('plan.minutes', { value: task.estimated_minutes })}
                </li>
              ))}
            </ul>
          ) : <p className="type-caption text-ink-2">{t('plan.proposal.none')}</p>}
        </section>
        <section className="space-y-1">
          <h3 className="type-body-sm font-medium text-ink">{t('plan.proposal.removed')}</h3>
          {draft.diff.remove.length ? (
            <ul className="space-y-1 type-caption text-ink-2">
              {draft.diff.remove.map((id) => (
                <li key={id} className="break-all">{t('plan.proposal.removedItem', { id })}</li>
              ))}
            </ul>
          ) : <p className="type-caption text-ink-2">{t('plan.proposal.none')}</p>}
        </section>
      </div>
      {draft.unscheduled_tasks.length ? (
        <section className="space-y-1">
          <h3 className="type-body-sm font-medium text-ink">{t('plan.proposal.unscheduled')}</h3>
          <ul className="space-y-1 type-caption text-ink-2">
            {draft.unscheduled_tasks.map((item) => (
              <li key={item.id} className="break-words">
                {item.title ?? item.subject_name ?? t('plan.untitled')} · {t('plan.minutes', { value: item.estimated_minutes })}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {warnings.length ? (
        <section className="space-y-1">
          <h3 className="type-body-sm font-medium text-ink">{t('plan.proposal.warnings')}</h3>
          <ul className="flex flex-wrap gap-2">
            {warnings.map((warning) => (
              <li key={warning} className="rounded-pill bg-warning-100 px-3 py-1 type-caption text-warning">
                {warning === 'PLAN_OVER_CAPACITY'
                  ? t('plan.proposal.overCapacity')
                  : warning === 'PLAN_LLM_UNAVAILABLE'
                    ? t('plan.proposal.llmFallback')
                    : warning}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy} onClick={onConfirm}>{t('plan.proposal.confirm')}</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onReject}>{t('plan.proposal.reject')}</Button>
      </div>
    </Card>
  )
}

function MoveDialog({
  task, timezone, busy, onClose, onSubmit,
}: {
  task: Task
  timezone: string
  busy: boolean
  onClose: () => void
  onSubmit: (startsAt: string, endsAt: string) => void
}) {
  const { t } = useI18n()
  const [value, setValue] = useState(() => toZonedInput(task.starts_at, timezone))
  const [invalid, setInvalid] = useState(false)
  const duration = Math.max(0, Date.parse(task.ends_at) - Date.parse(task.starts_at))
  return (
    <Modal
      open
      onClose={onClose}
      title={t('plan.move.title')}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{t('plan.move.cancel')}</Button>
        <Button
          disabled={busy || invalid}
          onClick={() => {
            if (!value) {
              setInvalid(true)
              return
            }
            const start = fromZonedInput(value, timezone)
            onSubmit(start, new Date(Date.parse(start) + duration).toISOString())
          }}
        >
          {t('plan.move.submit')}
        </Button>
      </>}
    >
      <div className="space-y-3">
        <Input
          label={t('plan.move.start')}
          type="datetime-local"
          value={value}
          onChange={(event) => {
            setValue(event.currentTarget.value)
            setInvalid(!event.currentTarget.value)
          }}
          error={invalid ? t('plan.error.validation') : undefined}
        />
        <p className="type-caption text-ink-2">
          {t('plan.move.duration', { value: Math.round(duration / 60000) })}
        </p>
      </div>
    </Modal>
  )
}

function ActualMinutesDialog({
  task, busy, onClose, onSubmit,
}: {
  task: Task
  busy: boolean
  onClose: () => void
  onSubmit: (minutes: number) => void
}) {
  const { t } = useI18n()
  const [value, setValue] = useState(() =>
    task.actual_minutes === null || task.actual_minutes === undefined ? '' : String(task.actual_minutes))
  const [invalid, setInvalid] = useState(false)
  return (
    <Modal
      open
      onClose={onClose}
      title={t('plan.actualDialog.title')}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{t('plan.actualDialog.cancel')}</Button>
        <Button
          disabled={busy || invalid}
          onClick={() => {
            const minutes = Number(value)
            if (value.trim() === '' || !Number.isInteger(minutes) || minutes < 0) {
              setInvalid(true)
              return
            }
            onSubmit(minutes)
          }}
        >
          {t('plan.actualDialog.submit')}
        </Button>
      </>}
    >
      <Input
        label={t('plan.actualDialog.label')}
        type="number"
        min={0}
        inputMode="numeric"
        value={value}
        onChange={(event) => {
          setValue(event.currentTarget.value)
          const minutes = Number(event.currentTarget.value)
          setInvalid(!Number.isInteger(minutes) || minutes < 0)
        }}
        error={invalid ? t('plan.error.validation') : undefined}
      />
    </Modal>
  )
}

function MiniCheckDialog({
  task, sessionId, onClose, onConfirmed,
}: {
  task: Task
  sessionId?: string
  onClose: () => void
  onConfirmed: () => void
}) {
  const { t } = useI18n()
  const [state, setState] = useState<'loading' | 'ready' | 'unavailable' | 'error'>('loading')
  const [session, setSession] = useState<CheckSession | null>(null)
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({})
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<CheckCompleteResult | null>(null)
  const [failure, setFailure] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const load = async () => {
      try {
        const id = sessionId ?? (await requestMiniCheck(task)).check_session_id
        if (!id) {
          setState('unavailable')
          return
        }
        const loaded = await loadCheckSession(id, controller.signal)
        if (controller.signal.aborted) return
        setSession(loaded)
        setState(loaded.questions.length ? 'ready' : 'unavailable')
      } catch (error) {
        if (controller.signal.aborted) return
        setState(isUnavailable(error) ? 'unavailable' : 'error')
      }
    }
    void load()
    return () => controller.abort()
  }, [sessionId, task])

  const questionOptions = (question: CheckQuestion) =>
    (question.options ?? []).map((option, index) => {
      if (typeof option === 'string') return { id: option, label: option }
      return {
        id: option.id ?? String(index),
        label: option.label ?? option.text ?? option.id ?? String(index),
      }
    })

  const isMultiple = (question: CheckQuestion) => /multiple|multi/i.test(question.format)
  const isChoice = (question: CheckQuestion) =>
    /choice|single|multiple/i.test(question.format) || questionOptions(question).length > 0

  const setAnswer = (question: CheckQuestion, optionId: string, checked: boolean) => {
    setAnswers((current) => {
      if (isMultiple(question)) {
        const previous = Array.isArray(current[question.question_id])
          ? current[question.question_id] as string[]
          : []
        return {
          ...current,
          [question.question_id]: checked
            ? [...previous, optionId]
            : previous.filter((item) => item !== optionId),
        }
      }
      return { ...current, [question.question_id]: optionId }
    })
  }

  const submit = async () => {
    if (!session || submitting) return
    const unanswered = session.questions.some((question) => {
      const answer = answers[question.question_id]
      return answer === undefined || answer === '' || (Array.isArray(answer) && !answer.length)
    })
    if (unanswered) {
      setFailure(t('plan.error.validation'))
      return
    }
    setSubmitting(true)
    setFailure('')
    try {
      const payload: CheckAnswer[] = session.questions.map((question) => ({
        question_id: question.question_id,
        answer: answers[question.question_id] ?? '',
      }))
      await submitCheckAnswers(session, payload)
      const latest = await loadCheckSession(session.session_id)
      const completed = await completeCheck(latest)
      setResult(completed)
      if (completed.confirmed_plan_task_id) onConfirmed()
    } catch (error) {
      if (isUnavailable(error)) {
        setState('unavailable')
      } else {
        setFailure(t(planError(error).key, { rule: planError(error).rule ?? '' }))
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('plan.miniCheck.title')}
      footer={result ? (
        <Button onClick={onClose}>{t('plan.miniCheck.close')}</Button>
      ) : state === 'unavailable' || state === 'error' ? (
        <Button variant="ghost" onClick={onClose}>{t('plan.miniCheck.close')}</Button>
      ) : (
        <>
          <Button variant="ghost" onClick={onClose}>{t('plan.miniCheck.close')}</Button>
          <Button loading={submitting} disabled={!session} onClick={() => void submit()}>
            {submitting ? t('plan.miniCheck.submitting') : t('plan.miniCheck.submit')}
          </Button>
        </>
      )}
    >
      {state === 'loading' ? <p role="status" className="type-body-sm text-ink-2">{t('plan.miniCheck.loading')}</p> : null}
      {state === 'unavailable' ? (
        <p role="status" className="type-body-sm text-ink-2">{t('plan.miniCheck.unavailable')}</p>
      ) : null}
      {state === 'error' ? (
        <p role="alert" className="type-body-sm text-error">{t('plan.miniCheck.error')}</p>
      ) : null}
      {state === 'ready' && session && !result ? (
        <div className="space-y-4">
          <p className="type-body-sm text-ink-2">
            {t('plan.miniCheck.description', { count: session.questions.length })}
          </p>
          <ol className="space-y-4">
            {session.questions.map((question, index) => {
              const options = questionOptions(question)
              const choice = isChoice(question)
              const multiple = isMultiple(question)
              const value = answers[question.question_id]
              return (
                <li key={question.question_id} className="space-y-2">
                  <h3 className="type-body font-medium text-ink">
                    {t('plan.miniCheck.question', { index: index + 1 })}. {question.prompt}
                  </h3>
                  {question.source_quote ? (
                    <p className="type-caption text-ink-2">{t('plan.miniCheck.source')}: «{question.source_quote}»</p>
                  ) : null}
                  {choice ? (
                    <div className="space-y-1">
                      <p className="type-caption text-ink-2">
                        {multiple ? t('plan.miniCheck.chooseMany') : t('plan.miniCheck.chooseOne')}
                      </p>
                      {options.map((option) => {
                        const checked = multiple
                          ? Array.isArray(value) && value.includes(option.id)
                          : value === option.id
                        return (
                          <label key={option.id} className="flex items-start gap-2 type-body-sm text-ink">
                            <input
                              type={multiple ? 'checkbox' : 'radio'}
                              name={'check-' + question.question_id}
                              value={option.id}
                              checked={checked}
                              onChange={(event) => setAnswer(question, option.id, event.currentTarget.checked)}
                              className="mt-1 accent-teal-500"
                            />
                            <span>{option.label}</span>
                          </label>
                        )
                      })}
                    </div>
                  ) : (
                    <textarea
                      aria-label={t('plan.miniCheck.answerPlaceholder')}
                      placeholder={/explain/i.test(question.format)
                        ? t('plan.miniCheck.explanationPlaceholder')
                        : t('plan.miniCheck.answerPlaceholder')}
                      value={typeof value === 'string' ? value : ''}
                      onChange={(event) => {
                        const answer = event.currentTarget.value
                        setAnswers((current) => ({ ...current, [question.question_id]: answer }))
                      }}
                      className="focus-ring min-h-24 w-full rounded-sm border border-border bg-surface p-3 type-body text-ink placeholder:text-ink-muted"
                    />
                  )}
                </li>
              )
            })}
          </ol>
          {failure ? <p role="alert" className="type-body-sm text-error">{failure}</p> : null}
        </div>
      ) : null}
      {result ? (
        <div role="status" className="space-y-2">
          <h3 className="type-body font-medium text-ink">{t('plan.miniCheck.result')}</h3>
          <p className="type-body-sm text-ink">
            {t('plan.miniCheck.score', {
              value: Math.round(result.score <= 1 ? result.score * 100 : result.score),
            })}
          </p>
          <p className={cn('type-body-sm', result.mastered ? 'text-success' : 'text-ink-2')}>
            {result.mastered ? t('plan.miniCheck.mastered') : t('plan.miniCheck.notMastered')}
          </p>
          <p className="type-caption text-ink-2">
            {result.confirmed_plan_task_id ? t('plan.miniCheck.confirmed') : t('plan.miniCheck.notConfirmed')}
          </p>
        </div>
      ) : null}
    </Modal>
  )
}

export function PlanPage() {
  const { t, locale } = useI18n()
  const [view, setView] = useState<View>('week')
  const [day, setDay] = useState(todayInBrowser)
  const [week, setWeek] = useState<Plan | null>(null)
  const [month, setMonth] = useState<MonthPlan | null>(null)
  const [draft, setDraft] = useState<Proposal | null>(null)
  const [error, setError] = useState<ReturnType<typeof planError>>()
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  const [moving, setMoving] = useState<Task | null>(null)
  const [actualTask, setActualTask] = useState<Task | null>(null)
  const [miniCheck, setMiniCheck] = useState<{ task: Task; sessionId?: string } | null>(null)

  const from = view === 'week' ? monday(day) : monthStart(day)
  const to = view === 'week' ? shiftDay(from, 6) : monthEnd(day)
  const timezone = week?.timezone ?? month?.timezone ?? 'UTC'

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(undefined)
    if (view === 'week') {
      loadPlan(from, to, controller.signal).then((result) => {
        if (controller.signal.aborted) return
        setWeek(result.plan)
        setDraft(result.draft)
      }).catch((failure) => {
        if (!controller.signal.aborted) setError(planError(failure))
      }).finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    } else {
      loadMonth(from, to, controller.signal).then((result) => {
        if (controller.signal.aborted) return
        setMonth(result)
      }).catch((failure) => {
        if (!controller.signal.aborted) setError(planError(failure))
      }).finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    }
    return () => controller.abort()
  }, [view, from, to, revision])

  const refresh = () => setRevision((value) => value + 1)

  function navigate(next: string) {
    if (!next) return
    setWeek(null)
    setMonth(null)
    setDraft(null)
    setError(undefined)
    setNotice('')
    setDay(next)
  }

  function switchView(next: View) {
    if (next === view) return
    setWeek(null)
    setMonth(null)
    setDraft(null)
    setError(undefined)
    setNotice('')
    setView(next)
  }

  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError(undefined)
    setNotice('')
    try {
      await action()
    } catch (failure) {
      setError(planError(failure))
    } finally {
      setBusy(false)
    }
  }

  const mutate = (task: Task, patch: TaskPatch, message: string) => run(async () => {
    await updateTask(task, patch)
    setNotice(message)
    refresh()
  })

  const actions: TaskActions = {
    busy,
    onPin: (task) => void mutate(
      task,
      { is_pinned: !task.is_pinned },
      task.is_pinned ? 'plan.notice.unpinned' : 'plan.notice.pinned',
    ),
    onSkip: (task) => void mutate(task, { status: 'skipped' }, 'plan.notice.skipped'),
    onMove: (task) => setMoving(task),
    onActual: (task) => setActualTask(task),
    onRollback: (task) => void run(async () => {
      await rollbackTask(task)
      setNotice('plan.notice.rolledBack')
      refresh()
    }),
    onDone: (task) => void run(async () => {
      const completed = await completeTask(task)
      if (completed.mini_check_required) {
        setMiniCheck({ task, sessionId: completed.check_session_id ?? undefined })
        setNotice(completed.check_session_id ? '' : 'plan.notice.doneNeedsCheck')
      } else {
        setNotice(task.kind === 'rest' ? 'plan.notice.rest' : 'plan.notice.done')
      }
      refresh()
    }),
  }

  async function generate() {
    const targetStart = view === 'week' ? from : monday(day)
    const targetEnd = shiftDay(targetStart, 6)
    const baseVersion = view === 'week' && week?.plan_id ? week.version : undefined
    await run(async () => {
      setDraft(await generatePlan(targetStart, targetEnd, baseVersion))
      setNotice('plan.notice.generated')
    })
  }

  async function confirm() {
    if (!draft) return
    await run(async () => {
      await confirmPlan(draft)
      setDraft(null)
      setNotice('plan.notice.confirmed')
      refresh()
    })
  }

  async function reject() {
    if (!draft) return
    await run(async () => {
      await rejectPlan(draft)
      setDraft(null)
      setNotice('plan.notice.rejected')
    })
  }

  const currentWeek = view === 'week' ? (week?.plan_id ? week : draft ?? week) : null
  const showWeekEmpty = view === 'week' && !loading && week && !week.plan_id && !draft && !week.tasks.length
  const showMonthEmpty = view === 'month' && !loading && month && !month.tasks.length
  const showWeekBoard = Boolean(currentWeek && (currentWeek.tasks.length > 0 || (week?.plan_id ?? false)))
  const shortDate = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' })
  const monthTitle = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' })
  const periodLabel = view === 'week'
    ? shortDate.format(new Date(from + 'T12:00:00Z')) + ' – ' + shortDate.format(new Date(to + 'T12:00:00Z'))
    : monthTitle.format(new Date(from + 'T12:00:00Z'))

  return (
    <div className="study-page study-plan space-y-5" aria-busy={loading || busy || undefined}>
      <header className="study-heading flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="type-h2 text-ink">{t('plan.title')}</h1>
          <p className="type-body-sm text-ink-2">{t('plan.subtitle')}</p>
        </div>
        <div className="study-links flex flex-wrap gap-3">
          <Link to="/schedule" className="focus-ring type-button text-teal-500">{t('plan.openSchedule')}</Link>
          <Link to="/subjects" className="focus-ring type-button text-teal-500">{t('app.sections.subjects')}</Link>
        </div>
      </header>

      <Card className="study-panel space-y-3 border border-border">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <Chip selected={view === 'week'} onClick={() => switchView('week')}>{t('plan.view.week')}</Chip>
            <Chip selected={view === 'month'} onClick={() => switchView('month')}>{t('plan.view.month')}</Chip>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              aria-label={t('plan.prev')}
              leadingIcon={<Icon name="chevronLeft" size={16} />}
              disabled={loading || busy}
              onClick={() => navigate(view === 'week' ? shiftDay(day, -7) : shiftMonth(day, -1))}
            />
            <Button
              size="sm"
              variant="ghost"
              disabled={loading || busy}
              onClick={() => navigate(todayInBrowser())}
            >
              {t('plan.today')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              aria-label={t('plan.next')}
              leadingIcon={<Icon name="chevronRight" size={16} />}
              disabled={loading || busy}
              onClick={() => navigate(view === 'week' ? shiftDay(day, 7) : shiftMonth(day, 1))}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <p className="type-h3 text-ink">{periodLabel}</p>
            {week && view === 'week' ? <p className="type-caption text-ink-2">{timezone}</p> : null}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Input
              label={t('plan.date')}
              type="date"
              value={day}
              min="1970-01-05"
              max="9998-12-24"
              disabled={loading || busy}
              containerClassName="w-40"
              onChange={(event) => navigate(event.currentTarget.value)}
            />
            <Button
              size="sm"
              loading={busy}
              onClick={() => void generate()}
            >
              {t(week?.plan_id || draft ? 'plan.regenerate' : 'plan.generate')}
            </Button>
          </div>
        </div>
        {notice ? <p role="status" className="type-body-sm text-ink">{t(notice)}</p> : null}
        {error ? (
          <div role="alert" className="space-y-2 type-body-sm text-error">
            <p>{t(error.key, { rule: error.rule ?? '' })}</p>
            <Button size="sm" variant="secondary" onClick={refresh}>{t('plan.retry')}</Button>
          </div>
        ) : null}
      </Card>

      {loading && !week && !month ? <Skeleton className="h-24 w-full" /> : null}

      {showWeekEmpty ? (
        <Card className="border border-border">
          <EmptyState
            title={t('plan.empty.title')}
            description={t('plan.empty.description')}
            action={<Button size="sm" loading={busy} onClick={() => void generate()}>{t('plan.generate')}</Button>}
          />
        </Card>
      ) : null}

      {showMonthEmpty ? (
        <Card className="border border-border">
          <EmptyState
            title={t('plan.month.empty')}
            description={t('plan.empty.description')}
            action={<Button size="sm" loading={busy} onClick={() => void generate()}>{t('plan.generate')}</Button>}
          />
        </Card>
      ) : null}

      {showWeekBoard && currentWeek ? (
        <>
          <RestWindowIndicator windows={currentWeek.rest_windows} timezone={currentWeek.timezone || timezone} />
          <WeekBoard start={from} snapshot={currentWeek} actions={actions} />
          <OverloadPanel snapshot={currentWeek} />
        </>
      ) : null}

      {view === 'month' && month && month.tasks.length > 0 ? (
        <>
          <RestWindowIndicator windows={month.rest_windows} timezone={timezone} />
          <MonthBoard month={month} actions={actions} />
        </>
      ) : null}

      {draft ? (
        <ProposalReview
          draft={draft}
          busy={busy}
          onConfirm={() => void confirm()}
          onReject={() => void reject()}
        />
      ) : null}

      {moving ? (
        <MoveDialog
          key={moving.id}
          task={moving}
          timezone={timezone}
          busy={busy}
          onClose={() => setMoving(null)}
          onSubmit={(startsAt, endsAt) => {
            const task = moving
            setMoving(null)
            void mutate(task, { starts_at: startsAt, ends_at: endsAt }, 'plan.notice.moved')
          }}
        />
      ) : null}

      {actualTask ? (
        <ActualMinutesDialog
          key={actualTask.id}
          task={actualTask}
          busy={busy}
          onClose={() => setActualTask(null)}
          onSubmit={(minutes) => {
            const task = actualTask
            setActualTask(null)
            void mutate(task, { actual_minutes: minutes }, 'plan.notice.actual')
          }}
        />
      ) : null}

      {miniCheck ? (
        <MiniCheckDialog
          key={miniCheck.task.id + (miniCheck.sessionId ?? '')}
          task={miniCheck.task}
          sessionId={miniCheck.sessionId}
          onClose={() => setMiniCheck(null)}
          onConfirmed={() => {
            setNotice('plan.notice.doneConfirmed')
            refresh()
          }}
        />
      ) : null}
    </div>
  )
}
