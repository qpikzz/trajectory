import { useEffect, useState } from 'react'
import { Button, Card, Icon, Skeleton } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../../router/Link'
import { monday, shiftDay, todayInBrowser } from '../schedule/dates'
import { Field } from '../schedule/ManualForms'
import { confirmPlan, generatePlan, loadPlan, planError, rejectPlan, type Plan, type Proposal } from './api'

function WeekBoard({ start, snapshot }: { start: string; snapshot: Plan | Proposal }) {
  const { t, locale } = useI18n()
  const showDate = new Intl.DateTimeFormat(locale, { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' })
  const showTime = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: snapshot.timezone })
  const time = (value: string) => showTime.format(new Date(value))
  const days = Array.from({ length: 7 }, (_, index) => shiftDay(start, index))
  return <>
    {snapshot.daily_max_minutes !== undefined && (
      <p className="type-body-sm text-ink-2">
        {t('weeklyPlan.capacity', { limit: snapshot.daily_max_minutes, pause: snapshot.break_minutes ?? 0 })}
      </p>
    )}
    <ol className="week-rail study-week" key={start}>
      {days.map((day) => {
        const tasks = snapshot.tasks.filter((task) => task.date === day)
        const rest = snapshot.rest_windows.find((item) => item.date === day)
        return <li key={day} className="week-day" data-has-tasks={tasks.length > 0} data-light-day={day === snapshot.light_day || undefined}>
          <Card className="study-panel study-plan-day space-y-2 border border-border-subtle">
            <header className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="type-title text-ink">{showDate.format(new Date(day + 'T00:00:00Z'))}</h3>
              <span className="type-caption text-ink-2">
                {day === snapshot.light_day
                  ? t('weeklyPlan.lightDay', { limit: snapshot.light_day_max_minutes ?? 0 })
                  : t('weeklyPlan.minutes', { count: tasks.reduce((sum, task) => sum + task.estimated_minutes, 0) })}
              </span>
            </header>
            {tasks.length ? <ul className="divide-y divide-border-subtle">
              {tasks.map((task) => <li key={task.id} className="week-task">
                <p className="week-task-time type-body-sm">{time(task.starts_at)}–{time(task.ends_at)}</p>
                <div className="min-w-0 flex-1">
                  <p className="break-words type-body text-ink">{task.title}</p>
                  {task.subject_name !== task.title && <p className="type-caption text-ink-2">{task.subject_name}</p>}
                </div>
              </li>)}
            </ul> : <p className="type-body-sm text-ink-2">{t('weeklyPlan.noTasks')}</p>}
            {rest && <p className="flex items-center gap-2 type-caption text-ink-2">
              <Icon name="moon" size={16} />{t('weeklyPlan.rest', { start: time(rest.start), end: time(rest.end) })}
            </p>}
          </Card>
        </li>
      })}
    </ol>
    {!!snapshot.unscheduled_tasks.length && <Card className="study-panel space-y-2 border border-border">
      <h3 className="flex items-center gap-2 type-title text-ink"><Icon name="list" size={20} />{t('weeklyPlan.backlog')}</h3>
      <p className="type-body-sm text-ink-2">{t('weeklyPlan.backlogHint')}</p>
      <ul className="divide-y divide-border">
        {snapshot.unscheduled_tasks.map((item) => <li key={item.id} className="break-words py-2 type-body-sm text-ink">
          {item.title} · {t('weeklyPlan.minutes', { count: item.estimated_minutes })}
        </li>)}
      </ul>
    </Card>}
  </>
}

export function WeeklyPlanPage() {
  const { t, locale } = useI18n()
  const [day, setDay] = useState(todayInBrowser)
  const [data, setData] = useState<Awaited<ReturnType<typeof loadPlan>> | null>(null)
  const [error, setError] = useState<ReturnType<typeof planError>>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const start = monday(day)
  const end = shiftDay(start, 6)
  const shortDate = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' })
  const dateLabel = (value: string) => shortDate.format(new Date(value + 'T00:00:00Z'))

  useEffect(() => {
    const controller = new AbortController()
    loadPlan(start, end, controller.signal).then((result) => {
      if (!controller.signal.aborted) setData(result)
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(planError(failure))
    })
    return () => controller.abort()
  }, [start, end, revision])

  function navigate(next: string) {
    if (!next || next < '1970-01-05' || next > '9998-12-24') return
    if (monday(next) !== start) {
      setData(null)
      setError(undefined)
      setNotice('')
    }
    setDay(next)
  }

  async function act(action: 'generate' | 'confirm' | 'reject') {
    if (!data || busy) return
    setBusy(true)
    setError(undefined)
    setNotice('')
    try {
      if (action === 'generate') {
        setData({ ...data, draft: await generatePlan(start, end, data.plan.version) })
        setNotice('weeklyPlan.previewReady')
      } else if (data.draft) {
        if (action === 'confirm') {
          setData({ plan: await confirmPlan(data.draft), draft: null })
          setNotice('weeklyPlan.saved')
        } else {
          await rejectPlan(data.draft)
          setData({ plan: data.plan, draft: null })
          setNotice('weeklyPlan.rejected')
        }
      }
    } catch (failure) {
      setError(planError(failure))
    } finally {
      setBusy(false)
    }
  }

  const snapshot = data?.draft ?? data?.plan
  return <div className="study-page study-plan space-y-5">
    <header className="study-heading flex flex-wrap items-center justify-between gap-3">
      <h1 className="type-h2 text-ink">{t('schedule.planTitle')}</h1>
      <div className="study-links flex flex-wrap gap-3">
        <Link to="/schedule" className="focus-ring type-button text-teal-500">{t('weeklyPlan.openSchedule')}</Link>
        <Link to="/subjects" className="focus-ring type-button text-teal-500">{t('app.sections.subjects')}</Link>
      </div>
    </header>
    <Card className="study-panel space-y-3 border border-border">
      <h2 className="type-h3 text-ink">{t('weeklyPlan.title')}</h2>
      <p className="type-body text-ink">{dateLabel(start)} – {dateLabel(end)} {start.slice(0, 4)}</p>
      {snapshot && <p className="type-caption text-ink-2">{snapshot.timezone}</p>}
      <div className="flex flex-wrap items-end gap-2">
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => navigate(shiftDay(day, -7))}>{t('schedule.previous')}</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => navigate(todayInBrowser())}>{t('schedule.today')}</Button>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => navigate(shiftDay(day, 7))}>{t('schedule.next')}</Button>
        <Field label={t('schedule.pickDate')} type="date" disabled={busy} value={day} min="1970-01-05" max="9998-12-24"
          onChange={(event) => navigate(event.currentTarget.value)} />
      </div>
      {data && <Button size="sm" loading={busy} onClick={() => void act('generate')}>
        {t(data.draft || data.plan.plan_id ? 'weeklyPlan.regenerate' : 'weeklyPlan.generate')}
      </Button>}
      {notice && <p role="status" className="type-body-sm text-ink">{t(notice)}</p>}
      {error && <div role="alert" className="space-y-2 type-body-sm text-error">
        <p>{t(error.key, { rule: error.rule ?? '' })}</p>
        {(!data || error.key === 'weeklyPlan.stale') && <Button size="sm" variant="secondary" onClick={() => {
          setError(undefined)
          setData(null)
          setRevision((value) => value + 1)
        }}>{t('schedule.retry')}</Button>}
      </div>}
    </Card>
    {!data && !error && <Skeleton className="h-20 w-full" />}
    {data?.draft && <Card className="study-panel study-preview surface-enter space-y-3 border border-teal-500">
      <h2 className="type-h3 text-ink">{t('weeklyPlan.preview')}</h2>
      <p className="type-body-sm text-ink-2">{t('weeklyPlan.changes', {
        added: data.draft.diff.add.length, changed: data.draft.diff.update.length, removed: data.draft.diff.remove.length,
      })}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy} onClick={() => void act('confirm')}>{t('weeklyPlan.confirm')}</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act('reject')}>{t('weeklyPlan.reject')}</Button>
      </div>
    </Card>}
    {data && !data.draft && !data.plan.plan_id && <p className="study-empty type-body-sm text-ink-2">{t('weeklyPlan.empty')}</p>}
    {data && snapshot && (data.draft || data.plan.plan_id) && <WeekBoard start={start} snapshot={snapshot} />}
  </div>
}
