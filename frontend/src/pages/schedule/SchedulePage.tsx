import { TaskList } from '../progress/TaskList'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Card, Skeleton } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { Link } from '../../router/Link'
import { loadPlanRange, type Plan } from '../plan/api'
import { Field, ManualForm, SelectField } from './ManualForms'
import {
  monday, monthEnd, monthStart, rangeDays, shiftDay, shiftMonth, todayInBrowser,
} from './dates'
import {
  deadlinePath, listPatterns, listSubjects, loadWeek, patternPath, semesterPath,
  type Deadline, type Pattern, type Semester, type Subject, type Week,
} from './api'

type Editors = { kind: 'semester'; record?: Semester } | { kind: 'pattern'; record?: Pattern } | { kind: 'deadline'; record?: Deadline }

function ScheduleEditor({ editor, week, subjects, day, onSaved, onCancel }: {
  editor: Editors; week: Week; subjects: Subject[]; day: string; onSaved: () => void; onCancel: () => void
}) {
  const { t, locale } = useI18n()
  const formatDay = (date: string) => new Intl.DateTimeFormat(locale, {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(date + 'T00:00:00Z'))
  const { record } = editor
  const base = { onSaved, onCancel }
  const subject = (id?: string) => <SelectField label={t('schedule.subject')} name="subject_id"
    required defaultValue={id ?? subjects[0]?.id}>
    {subjects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
  </SelectField>

  if (editor.kind === 'semester') {
    const semester = editor.record
    return <ManualForm {...base} path={semesterPath} record={semester} method={record ? 'PUT' : undefined}
      payload={(data) => Object.fromEntries(data)}>
      <Field label={t('schedule.semesterStart')} name="start_date" required type="date" defaultValue={semester?.start_date ?? day} />
      <Field label={t('schedule.semesterEnd')} name="end_date" required type="date" defaultValue={semester?.end_date} />
      <SelectField label={t('schedule.firstParity')} name="first_week_parity" defaultValue={semester?.first_week_parity ?? 'odd'}>
        <option value="odd">{t('schedule.odd')}</option>
        <option value="even">{t('schedule.even')}</option>
      </SelectField>
    </ManualForm>
  }
  if (editor.kind === 'pattern') {
    const pattern = editor.record
    const weekdays = Array.from({ length: 7 }, (_, index) => new Intl.DateTimeFormat(locale, {
      weekday: 'long', timeZone: 'UTC',
    }).format(new Date(Date.UTC(2026, 0, index + 5))))
    return <ManualForm {...base} path={patternPath} record={pattern}
      payload={(data) => ({ ...Object.fromEntries(data), weekday: Number(data.get('weekday')) })}>
      {subject(pattern?.subject_id)}
      <SelectField label={t('schedule.semester')} name="semester_id" required
        defaultValue={pattern?.semester_id ?? week.semesters.find((item) => item.start_date <= day && day <= item.end_date)?.id}>
        {week.semesters.map((item) => <option key={item.id} value={item.id}>
          {formatDay(item.start_date)} – {formatDay(item.end_date)}
        </option>)}
      </SelectField>
      <SelectField label={t('schedule.weekday')} name="weekday" defaultValue={pattern?.weekday ?? 1}>
        {weekdays.map((name, index) => <option key={index} value={index + 1}>{name}</option>)}
      </SelectField>
      <SelectField label={t('schedule.repeat')} name="parity" defaultValue={pattern?.parity ?? 'every'}>
        <option value="every">{t('schedule.every')}</option>
        <option value="odd">{t('schedule.odd')}</option>
        <option value="even">{t('schedule.even')}</option>
      </SelectField>
      <Field label={t('schedule.startTime')} name="start_time" type="time" required defaultValue={pattern?.start_time} />
      <Field label={t('schedule.endTime')} name="end_time" type="time" required defaultValue={pattern?.end_time} />
      <Field label={t('schedule.place')} name="place" maxLength={120} defaultValue={pattern?.place} />
    </ManualForm>
  }
  const deadline = editor.record
  return <ManualForm {...base} path={deadlinePath} record={deadline}
    payload={(data) => ({ ...Object.fromEntries(data), weight: Number(data.get('weight')) })}>
    {subject(deadline?.subject_id)}
    <Field label={t('schedule.deadlineName')} name="title" required maxLength={120} defaultValue={deadline?.title} />
    <Field label={t('schedule.dueAt')} name="due_at" type="datetime-local" required defaultValue={deadline?.local_due_at} />
    <Field label={t('schedule.weight')} name="weight" type="number" required min={1} max={5} defaultValue={deadline?.weight ?? 3} />
  </ManualForm>
}

type ScheduleView = 'week' | 'month' | 'plan'

interface CalendarEvent {
  id: string
  label: string
  meta?: string
  tone: 'class' | 'deadline' | 'plan'
  order: string
}

function Calendar({
  days,
  events,
  view,
  locale,
  onPick,
  selectedDate,
  today,
}: {
  days: string[]
  events: Map<string, CalendarEvent[]>
  view: ScheduleView
  locale: string
  onPick: (day: string) => void
  selectedDate: string
  today: string
}) {
  const { t } = useI18n()
  const weekday = (day: string) => new Intl.DateTimeFormat(locale, {
    weekday: 'short', timeZone: 'UTC',
  }).format(new Date(day + 'T00:00:00Z'))
  const dayNumber = (day: string) => new Intl.DateTimeFormat(locale, {
    day: 'numeric', timeZone: 'UTC',
  }).format(new Date(day + 'T00:00:00Z'))
  const monthKey = days[Math.floor(days.length / 2)]?.slice(0, 7)

  return (
    <div className="study-calendar-scroll overflow-x-auto" role="region" aria-label={t('schedule.calendar')} tabIndex={0}>
      <div className={cn(
        'study-calendar-grid grid gap-1',
        view === 'week' ? 'study-calendar-week' : 'study-calendar-month',
      )}>
        {days.map((date) => {
          const items = events.get(date) ?? []
          const outside = view !== 'week' && date.slice(0, 7) !== monthKey
          return (
            <button
              key={date}
              type="button"
              onClick={() => onPick(date)}
              aria-pressed={date === selectedDate}
              aria-current={date === today ? 'date' : undefined}
              aria-label={new Intl.DateTimeFormat(locale, {
                weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC',
              }).format(new Date(date + 'T00:00:00Z'))}
              className={cn(
                'study-calendar-day focus-ring flex min-h-24 flex-col gap-1 rounded-sm border p-2 text-left transition-colors',
                outside
                  ? 'border-transparent bg-bg-base/40 text-ink-muted'
                  : 'border-border-subtle bg-surface hover:border-teal-500',
              )}
            >
              <span className="flex items-baseline justify-between gap-1">
                <span className="type-caption text-ink-muted">{weekday(date)}</span>
                <span className="type-body-sm font-medium text-ink">{dayNumber(date)}</span>
              </span>
              {items.slice(0, view === 'week' ? 5 : 3).map((item) => (
                <span
                  key={item.id}
                  className={cn(
                    'rounded-xs px-1 py-0.5 type-caption',
                    item.tone === 'class'
                      ? 'bg-teal-100 text-teal-500'
                      : item.tone === 'deadline'
                        ? 'bg-warning-100 text-warning'
                        : 'bg-coral-100 text-coral-700',
                  )}
                >
                  <span className="block truncate font-medium">{item.label}</span>
                  {item.meta ? <span className="block truncate opacity-80">{item.meta}</span> : null}
                </span>
              ))}
              {items.length > (view === 'week' ? 5 : 3) ? (
                <span className="type-caption text-ink-muted">
                  {t('schedule.calendar')} +{items.length - (view === 'week' ? 5 : 3)}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function SchedulePage() {
  const { t, locale } = useI18n()
  const [view, setView] = useState<ScheduleView>('week')
  const [day, setDay] = useState(todayInBrowser)
  const [data, setData] = useState<{ week: Week; subjects: Subject[]; patterns: Pattern[]; plan: Plan | null } | null>(null)
  const [editor, setEditor] = useState<Editors>()
  const [revision, setRevision] = useState(0)
  const [failed, setFailed] = useState(false)
  const editorHeading = useRef<HTMLHeadingElement>(null)
  const first = monday(day)
  const end = shiftDay(first, 6)
  const rangeStart = view === 'week' ? first : monthStart(day)
  const rangeEnd = view === 'week' ? end : monthEnd(day)
  const calendarStart = view === 'week' ? first : monday(monthStart(day))
  const calendarEnd = view === 'week' ? end : shiftDay(monday(monthEnd(day)), 6)

  useEffect(() => {
    if (editor) editorHeading.current?.focus()
  }, [editor])

  useEffect(() => {
    const controller = new AbortController()
    const plan = loadPlanRange(rangeStart, rangeEnd, controller.signal).catch(() => null)
    Promise.all([loadWeek(rangeStart, rangeEnd, controller.signal), listSubjects(controller.signal), listPatterns(controller.signal), plan])
      .then(([week, subjects, patterns, planData]) => {
        if (controller.signal.aborted) return
        setData({ week, subjects, patterns, plan: planData?.plan ?? null })
        setFailed(false)
      }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [rangeStart, rangeEnd, revision, view])

  function navigate(next: string) {
    if (!next || next === day || next < '1970-01-05' || next > '9998-12-24') return
    if (view === 'week' ? monday(next) !== first : monthStart(next) !== monthStart(day)) {
      setData(null)
      setFailed(false)
      setEditor(undefined)
    }
    setDay(next)
  }

  function changeView(next: ScheduleView) {
    if (next === view) return
    setView(next)
    setData(null)
    setFailed(false)
    setEditor(undefined)
  }

  const refresh = () => setRevision((value) => value + 1)
  const formatDay = (date: string) => new Intl.DateTimeFormat(locale, {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
  }).format(new Date(date + 'T00:00:00Z'))
  const nameById = useMemo(
    () => new Map(data?.subjects.map((subject) => [subject.id, subject.name])),
    [data],
  )
  const weekdayNames = Array.from({ length: 7 }, (_, index) => new Intl.DateTimeFormat(locale, {
    weekday: 'short', timeZone: 'UTC',
  }).format(new Date(Date.UTC(2026, 0, index + 5))))
  const edit = (name: string, select: Editors) => (
    <Button size="sm" variant="ghost" aria-label={t('schedule.editNamed', { name })} onClick={() => setEditor(select)}>
      {t('schedule.edit')}
    </Button>
  )

  const calendarDays = useMemo(
    () => rangeDays(calendarStart, calendarEnd),
    [calendarStart, calendarEnd],
  )
  const calendarEvents = useMemo(() => {
    const events = new Map<string, CalendarEvent[]>()
    const add = (date: string, event: CalendarEvent) => {
      const items = events.get(date) ?? []
      items.push(event)
      events.set(date, items)
    }
    data?.week.patterns.forEach((slot) => add(slot.date, {
      id: `class-${slot.id}-${slot.date}`,
      label: nameById.get(slot.subject_id) ?? t('schedule.pattern'),
      meta: `${slot.start_time}–${slot.end_time}${slot.place ? ` · ${slot.place}` : ''}`,
      tone: 'class',
      order: slot.start_time,
    }))
    data?.week.deadlines.forEach((deadline) => add(deadline.local_due_at.slice(0, 10), {
      id: `deadline-${deadline.id}`,
      label: deadline.title,
      meta: deadline.local_due_at.slice(11, 16),
      tone: 'deadline',
      order: deadline.local_due_at.slice(11, 16),
    }))
    data?.plan?.tasks.forEach((task) => add(task.date, {
      id: `plan-${task.id}-${task.date}`,
      label: task.title ?? task.subject_name ?? t('plan.untitled'),
      meta: `${task.subject_name ?? ''} · ${task.starts_at.slice(11, 16)}–${task.ends_at.slice(11, 16)}`,
      tone: 'plan',
      order: task.starts_at.slice(11, 16),
    }))
    events.forEach((items) => items.sort((left, right) => left.order.localeCompare(right.order)))
    return events
  }, [data, nameById, t])

  const planTasks = useMemo(
    () => [...(data?.plan?.tasks ?? [])].sort((left, right) =>
      `${left.date}${left.starts_at}`.localeCompare(`${right.date}${right.starts_at}`)),
    [data],
  )
  const selectedTasks = planTasks.filter(task => task.date === day)
  const monthLabel = new Intl.DateTimeFormat(locale, {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(monthStart(day) + 'T00:00:00Z'))
  const pickDay = (next: string) => {
    setDay(next)
    if (view !== 'week') setView('week')
  }
  const move = (delta: number) => navigate(
    view === 'week' ? shiftDay(day, delta * 7) : shiftMonth(day, delta),
  )

  return <div className="study-page study-schedule space-y-5">
    <header className="study-heading flex flex-wrap items-center justify-between gap-3">
      <h1 className="type-h2 text-ink">{t('schedule.planTitle')}</h1>
      <div className="study-links flex flex-wrap gap-3">
        <Link to="/plan" className="focus-ring type-button text-teal-500">{t('schedule.openPlan')}</Link>
        <Link to="/subjects" className="focus-ring type-button text-teal-500">{t('app.sections.subjects')}</Link>
      </div>
    </header>
    <Card className="study-panel space-y-3 border border-border">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="type-h3 text-ink">
          {view === 'week' ? `${formatDay(first)} – ${formatDay(end)}` : monthLabel}
        </h2>
        <div role="group" aria-label={t('schedule.calendar')} className="study-segments flex flex-wrap gap-1">
          {(['week', 'month', 'plan'] as const).map((item) => (
            <Button
              key={item}
              size="sm"
              variant={view === item ? 'primary' : 'ghost'}
              aria-pressed={view === item}
              onClick={() => changeView(item)}
            >
              {t(item === 'week' ? 'schedule.viewWeek' : item === 'month' ? 'schedule.viewMonth' : 'schedule.viewPlan')}
            </Button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        {data && <p className="type-caption text-ink-2">{data.week.timezone}</p>}
        <div className="flex flex-wrap items-end gap-2">
          <Button size="sm" variant="secondary" onClick={() => move(-1)}>
            {t('schedule.previous')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => navigate(data?.week.today ?? todayInBrowser())}>{t('schedule.today')}</Button>
          <Button size="sm" variant="secondary" onClick={() => move(1)}>
            {t('schedule.next')}
          </Button>
          <Field label={t('schedule.pickDate')} type="date" value={day} min="1970-01-05" max="9998-12-24"
            onChange={(event) => navigate(event.currentTarget.value)} />
        </div>
      </div>
    </Card>
    {failed && <div role="alert" className="space-y-2 type-body-sm text-error">
      <p>{t('schedule.error')}</p>
      <Button size="sm" variant="secondary" onClick={refresh}>{t('schedule.retry')}</Button>
    </div>}
    {!data && !failed && <Skeleton className="h-20 w-full" />}
    {data && <>
      <Card className="study-panel space-y-3 border border-border">
        <h2 className="type-h3 text-ink">{t('schedule.calendar')}</h2>
        <Calendar
          days={calendarDays}
          events={calendarEvents}
          view={view}
          locale={locale}
          onPick={pickDay}
          selectedDate={day}
          today={data.week.today}
        />
      </Card>
      {view !== 'plan' && <Card className="study-panel space-y-3 border border-border">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="type-h3">{day === data.week.today ? t('dashboard.report.today') : t('dashboard.today.tasks') + ' · ' + formatDay(day)}</h2>
          <Link to="/plan" className="focus-ring type-button text-teal-500">{t('schedule.openPlan')}</Link>
        </div>
        {!data.plan ? <Button variant="secondary" onClick={refresh}>{t('schedule.retry')}</Button>
          : selectedTasks.length ? <TaskList tasks={selectedTasks} zone={data.plan.timezone} />
          : <p className="type-body-sm text-ink-2">{t('schedule.noPlanTasks')}</p>}
      </Card>}
      {view === 'plan' ? (
        <Card className="study-panel space-y-3 border border-border">
          <h2 className="type-h3 text-ink">{t('schedule.allPlan')}</h2>
          {planTasks.length ? (
            <ul className="divide-y divide-border">
              {planTasks.map((task) => (
                <li key={task.id + task.date} className="flex flex-wrap justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="break-words type-body text-ink">{task.title ?? task.subject_name ?? t('plan.untitled')}</p>
                    <p className="break-words type-caption text-ink-2">
                      {formatDay(task.date)} · {task.starts_at.slice(11, 16)}–{task.ends_at.slice(11, 16)} · {task.subject_name}
                    </p>
                  </div>
                  <span className="type-caption text-ink-muted">
                    {t('weeklyPlan.minutes', { count: task.estimated_minutes })}
                  </span>
                </li>
              ))}
            </ul>
          ) : <p className="type-body-sm text-ink-2">{t('schedule.noPlanTasks')}</p>}
        </Card>
      ) : null}
      <Card className="study-panel space-y-3 border border-border">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => setEditor({ kind: 'semester' })}>{t('schedule.addSemester')}</Button>
          <Button size="sm" variant="secondary" disabled={!data.subjects.length || !data.week.semesters.length}
            onClick={() => setEditor({ kind: 'pattern' })}>{t('schedule.addPattern')}</Button>
          <Button size="sm" variant="secondary" disabled={!data.subjects.length}
            onClick={() => setEditor({ kind: 'deadline' })}>{t('schedule.addDeadline')}</Button>
        </div>
        {!data.subjects.length && <p className="type-body-sm text-ink-2">{t('schedule.noSubjects')}</p>}
        {data.subjects.length > 0 && !data.week.semesters.length && <p className="type-body-sm text-ink-2">{t('schedule.noSemesters')}</p>}
        {editor && <>
          <h2 ref={editorHeading} tabIndex={-1} className="type-h3 text-ink">{t('schedule.' + editor.kind)}</h2>
          <ScheduleEditor key={editor.kind + (editor.record?.id ?? '')} editor={editor} week={data.week}
            subjects={data.subjects} day={day} onCancel={() => setEditor(undefined)}
            onSaved={() => { setEditor(undefined); refresh() }} />
        </>}
      </Card>
      <Card className="study-panel space-y-3 border border-border">
        <h2 className="type-h3 text-ink">{t('schedule.classes')}</h2>
        {!data.week.patterns.length && <p className="type-body-sm text-ink-2">{t('schedule.noClasses')}</p>}
        <ul className="divide-y divide-border">
          {data.week.patterns.map((slot) => <li key={slot.id + slot.date} className="flex flex-wrap justify-between gap-2 py-2">
            <div className="min-w-0">
              <p className="break-all type-body text-ink">{nameById.get(slot.subject_id)}</p>
              <p className="break-words type-caption text-ink-2">
                {formatDay(slot.date)} · {slot.start_time}–{slot.end_time}
                {slot.place && <> · {slot.place}</>}
                {' · '}{t('schedule.' + slot.week_parity)}
              </p>
            </div>
            {slot.conflict && <span className="type-caption text-error">{t('schedule.overlap')}</span>}
          </li>)}
        </ul>
      </Card>
      <Card className="study-panel space-y-3 border border-border">
        <h2 className="type-h3 text-ink">{t('schedule.deadlines')}</h2>
        {!data.week.deadlines.length && <p className="type-body-sm text-ink-2">{t('schedule.noDeadlines')}</p>}
        <ul className="divide-y divide-border">
          {data.week.deadlines.map((deadline) => <li key={deadline.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <p className="break-all type-body text-ink">{deadline.title}</p>
              <p className="break-words type-caption text-ink-2">
                {nameById.get(deadline.subject_id)} · {formatDay(deadline.local_due_at.slice(0, 10))} {deadline.local_due_at.slice(11)}
                {' · '}{t('schedule.weightValue', { value: deadline.weight })}
              </p>
            </div>
            {edit(deadline.title, { kind: 'deadline', record: deadline })}
          </li>)}
        </ul>
      </Card>
      {(data.week.semesters.length > 0 || data.patterns.length > 0) && (
        <Card className="study-panel border border-border">
          <details className="space-y-3">
            <summary className="focus-ring cursor-pointer type-button text-ink">{t('schedule.manage')}</summary>
            <ul className="divide-y divide-border">
              {data.week.semesters.map((semester) => {
                const label = formatDay(semester.start_date) + ' – ' + formatDay(semester.end_date)
                return <li key={semester.id} className="flex flex-wrap items-center justify-between gap-2 py-2 type-body-sm text-ink">
                  <span>{label} · {t('schedule.' + semester.first_week_parity)}</span>
                  {edit(label, { kind: 'semester', record: semester })}
                </li>
              })}
              {data.patterns.map((pattern) => {
                const name = nameById.get(pattern.subject_id) ?? t('schedule.pattern')
                return <li key={pattern.id} className="flex flex-wrap items-center justify-between gap-2 py-2 type-body-sm text-ink">
                  <span className="min-w-0 break-words">{name} · {weekdayNames[pattern.weekday - 1]} {pattern.start_time}–{pattern.end_time}
                    {' · '}{t('schedule.' + pattern.parity)}</span>
                  {edit(name, { kind: 'pattern', record: pattern })}
                </li>
              })}
            </ul>
          </details>
        </Card>
      )}
    </>}
  </div>
}
