import { useEffect, useRef, useState } from 'react'
import { Button, Card, Skeleton } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../../router/Link'
import { Field, ManualForm, SelectField } from './ManualForms'
import {
  deadlinePath, listPatterns, listSubjects, loadWeek, patternPath, semesterPath,
  type Deadline, type Pattern, type Semester, type Subject, type Week,
} from './api'

function shiftDay(day: string, count: number) {
  const date = new Date(day + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + count)
  return date.toISOString().slice(0, 10)
}

function monday(day: string) {
  return shiftDay(day, -(new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7)
}

function todayInBrowser() {
  const date = new Date()
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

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

export function SchedulePage() {
  const { t, locale } = useI18n()
  const [day, setDay] = useState(todayInBrowser)
  const [data, setData] = useState<{ week: Week; subjects: Subject[]; patterns: Pattern[] } | null>(null)
  const [editor, setEditor] = useState<Editors>()
  const [revision, setRevision] = useState(0)
  const [failed, setFailed] = useState(false)
  const editorHeading = useRef<HTMLHeadingElement>(null)
  const first = monday(day)
  const end = shiftDay(first, 6)

  useEffect(() => {
    if (editor) editorHeading.current?.focus()
  }, [editor])

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([loadWeek(first, end, controller.signal), listSubjects(controller.signal), listPatterns(controller.signal)])
      .then(([week, subjects, patterns]) => {
        if (controller.signal.aborted) return
        setData({ week, subjects, patterns })
        setFailed(false)
      }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [first, end, revision])

  function navigate(next: string) {
    if (!next || next === day || next < '1970-01-05' || next > '9998-12-24') return
    if (monday(next) !== first) {
      setData(null)
      setFailed(false)
      setEditor(undefined)
    }
    setDay(next)
  }

  const refresh = () => setRevision((value) => value + 1)
  const formatDay = (date: string) => new Intl.DateTimeFormat(locale, {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
  }).format(new Date(date + 'T00:00:00Z'))
  const nameById = new Map(data?.subjects.map((subject) => [subject.id, subject.name]))
  const weekdayNames = Array.from({ length: 7 }, (_, index) => new Intl.DateTimeFormat(locale, {
    weekday: 'short', timeZone: 'UTC',
  }).format(new Date(Date.UTC(2026, 0, index + 5))))
  const edit = (name: string, select: Editors) => (
    <Button size="sm" variant="ghost" aria-label={t('schedule.editNamed', { name })} onClick={() => setEditor(select)}>
      {t('schedule.edit')}
    </Button>
  )

  return <div className="mx-auto w-full max-w-reading space-y-5 px-4 py-6 sm:px-6">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="type-h2 text-ink">{t('schedule.planTitle')}</h1>
      <Link to="/subjects" className="focus-ring type-button text-teal-500">{t('app.sections.subjects')}</Link>
    </header>
    <Card className="space-y-3 border border-border">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="type-h3 text-ink">{formatDay(first)} – {formatDay(end)}</h2>
          {data && <p className="type-caption text-ink-2">{data.week.timezone}</p>}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Button size="sm" variant="secondary" onClick={() => navigate(shiftDay(day, -7))}>{t('schedule.previous')}</Button>
          <Button size="sm" variant="ghost" onClick={() => navigate(data?.week.today ?? todayInBrowser())}>{t('schedule.today')}</Button>
          <Button size="sm" variant="secondary" onClick={() => navigate(shiftDay(day, 7))}>{t('schedule.next')}</Button>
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
      <Card className="space-y-3 border border-border">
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
      <Card className="space-y-3 border border-border">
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
      <Card className="space-y-3 border border-border">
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
        <Card className="border border-border">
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
