import { FlightField, SkyFooter } from './FlightField'
import { useAuth } from '../../auth/useAuth'
import { ShareReport } from './ShareReport'
import type { PosterStats } from './poster'
import { useEffect, useState } from 'react'
import { Button, Icon } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../../router/Link'
import { getStatsSummary, getPlanActual, todayInTimeZone, type PlanActualDay, type StatsSummary } from '../app/home-api'
import { shiftDay } from '../schedule/dates'
import { move, startOf, totals, type Period } from './period'
import './progress.css'

function Ring({ radius, value, goal, color }: { radius: number; value: number; goal: number; color: string }) {
  const ratio = goal ? Math.min(value / goal, 1) : 0
  return <g fill="none" strokeWidth="14" transform="rotate(-90 100 100)">
    <circle cx="100" cy="100" r={radius} stroke="var(--track)" />
    {ratio > 0 && <circle cx="100" cy="100" r={radius} stroke={color} pathLength="1"
      strokeDasharray="1" strokeDashoffset={1 - ratio} strokeLinecap="round" />}
  </g>
}

function Report({ summary }: { summary: StatsSummary }) {
  const { t, locale } = useI18n()
  const { user } = useAuth()
  const [poster, setPoster] = useState<PosterStats>()
  const today = todayInTimeZone(summary.timezone)
  const [period, setPeriod] = useState<Period>('week')
  const [day, setDay] = useState(today)
  const [attempt, retry] = useState(0)
  const start = startOf(day, period)
  const end = shiftDay(move(start, period, 1), -1)
  const previous = move(start, period, -1)
  const from = period === 'day' ? shiftDay(day, -6) : previous
  const key = [from, end, attempt].join('/')
  const [result, setResult] = useState<{ key: string; days: PlanActualDay[] | null }>()
  const rows = result?.key === key ? result.days : undefined
  useEffect(() => {
    const ctrl = new AbortController()
    void getPlanActual(from, end, ctrl.signal).then(
      data => { if (!ctrl.signal.aborted) setResult({ key, days: data.days }) },
      () => { if (!ctrl.signal.aborted) setResult({ key, days: null }) },
    )
    return () => ctrl.abort()
  }, [from, end, key])

  const current = (rows ?? []).filter(row => row.date >= start)
  const sum = totals(current)
  const past = (rows ?? []).filter(row => row.date >= previous && row.date < start)
  const elapsed = current.filter(row => row.date <= today)
  const baseline = totals(end > today ? past.slice(0, elapsed.length) : past)
  const change = baseline.minutes && sum.recorded ? Math.round((sum.minutes / baseline.minutes - 1) * 100) : null
  const bars = period === 'day' ? rows ?? [] : current
  const max = Math.max(1, ...bars.map(row => Math.max(row.planned_minutes, row.reported_actual_minutes ?? 0)))
  const date = (iso: string, options: Intl.DateTimeFormatOptions = { day:'numeric', month:'short' }) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone:'UTC' }).format(new Date(iso))
  const duration = (minutes: number | null) => minutes === null ? '—' :
    [minutes >= 60 && t('dashboard.report.hour', { n: Math.floor(minutes / 60) }),
      (minutes < 60 || minutes % 60 !== 0) && t('dashboard.report.minute', { n: minutes % 60 })].filter(Boolean).join(' ')
  const label = period === 'month' ? date(start, {month:'long',year:'numeric'}) :
    (period === 'week' ? date(start) + ' – ' : '') + date(end, {day:'numeric',month:'short',year:'numeric'})
  const navigate = (by: number) => {
    const next = move(start, period, by)
    setDay(next > today ? today : next)
  }
  return <div className="activity-report mx-auto max-w-dashboard space-y-5 text-ink">
    <header className="report-row report-head">
      <h1 className="type-h1">{t('app.sections.progress')}</h1>
      <Button className="report-share" leadingIcon={<Icon name="send" size={20} />} disabled={!rows || !user} onClick={() => user && setPoster({
        username: user.username, streak: summary.learning_streak_days ?? 0, period: label,
        tasks: sum.done, duration: duration(sum.recorded ? sum.minutes : null),
      })}>
        {t('dashboard.share.action')}
      </Button>
    </header>
    {poster && <ShareReport stats={poster} close={() => setPoster(undefined)} />}
    <div className="report-hero">
      <FlightField />
      <div className="report-fire"><Icon name="flame" size={28} />
        <strong>{summary.learning_streak_days ?? '—'}</strong>
        <span>{summary.learning_streak_days ? t('dashboard.share.days', { count: summary.learning_streak_days }) : t('dashboard.stats.streak')}</span>
      </div>
    </div>
    <div className="report-row">
      <div className="report-tabs">
        {(['day','week','month'] as const).map(item =>
          <button key={item} className="focus-ring" aria-pressed={period === item}
            onClick={() => setPeriod(item)}>{t('dashboard.report.' + item)}</button>)}
      </div>
      <div className="flex items-center gap-2">
        <button className="focus-ring size-11 grid place-items-center" aria-label={t('dashboard.report.prev')}
          onClick={() => navigate(-1)}><Icon name="chevronLeft" /></button>
        <span aria-live="polite" className="type-body-sm font-semibold">{label}</span>
        <button className="focus-ring size-11 grid place-items-center disabled:opacity-30" disabled={end >= today}
          aria-label={t('dashboard.report.next')} onClick={() => navigate(1)}><Icon name="chevronRight" /></button>
      </div>
    </div>
    {rows === undefined ? <p role="status">{t('common.states.loading')}</p> : rows === null ?
      <div role="alert">{t('dashboard.errorTitle')} <Button onClick={() => retry(n => n + 1)}>{t('common.actions.retry')}</Button></div> :
      <div key={key} className="report-grid">
        <section className="report-panel">
          <h2 className="type-h3">{t('dashboard.report.goals')}</h2>
          <div className="report-rings">
            <svg viewBox="0 0 200 200" aria-hidden="true">
              <Ring radius={86} value={sum.minutes} goal={sum.planned} color="var(--sky-orange)" />
              <Ring radius={65} value={sum.verified} goal={sum.done} color="var(--sky-secondary)" />
            </svg>
            <strong>{sum.planned && sum.recorded ? Math.round(sum.minutes / sum.planned * 100) + '%' : '—'}</strong>
          </div>
          <dl className="space-y-3 type-body-sm">
            <div className="report-row"><dt>{t('dashboard.report.time')}</dt><dd>{duration(sum.recorded ? sum.minutes : null)} / {duration(sum.planned)}</dd></div>
            <div className="report-row"><dt>{t('dashboard.report.proof')}</dt><dd>{sum.verified} / {sum.done}</dd></div>
          </dl>
        </section>
        <section className="report-panel">
          <h2 className="type-h3">{t('dashboard.report.study' + period)}</h2>
          <div className="report-row">
            <strong className="report-total">{duration(sum.recorded ? sum.minutes : null)}</strong>
            {change !== null && <span className="report-change type-body-sm">{change > 0 ? '+' : ''}{change}% {t('dashboard.report.vs')}</span>}
          </div>
          <p className="type-body-sm text-ink-2">{t('dashboard.report.done')} <b>{sum.done}</b></p>
          {period === 'day' && <p className="type-caption text-ink-2">{t('dashboard.report.seven')}</p>}
          <div className="report-bars" data-month={period === 'month'}>
            {bars.map(row => {
              const actual = row.reported_actual_minutes
              const hint = date(row.date) + ' · ' + duration(actual) + ' / ' + duration(row.planned_minutes)
              return <button key={row.date} className="focus-ring" title={hint} aria-label={hint} disabled={row.date > today}
                aria-current={row.date === day ? 'date' : undefined} onClick={() => { setDay(row.date); setPeriod('day') }}>
                <span className="report-track">
                  <span style={{ height: (actual ?? 0) / max * 100 + '%' }} />
                  {row.planned_minutes > 0 && <i style={{ bottom: row.planned_minutes / max * 100 + '%' }} />}
                </span>
                {period === 'month' ? <span className="whitespace-nowrap">{Number(row.date.slice(-2))}</span> : date(row.date, {weekday:'short'})}
              </button>
            })}
          </div>
          <p className="type-caption text-ink-2">{t('dashboard.report.legend')}</p>
        </section>
      </div>}
    {rows && !sum.recorded && <p className="type-body-sm text-ink-2">{t('dashboard.report.empty')}</p>}
    <div className="report-bottom"><SkyFooter />
    <Link to="/plan" className="focus-ring inline-flex items-center gap-2 type-button text-teal-500">{t('schedule.openPlan')}<Icon name="chevronRight" size={16} /></Link></div>
  </div>
}

export function ProgressPage() {
  const { t } = useI18n()
  const [summary, setSummary] = useState<StatsSummary | null>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const ctrl = new AbortController()
    void getStatsSummary(ctrl.signal).then(
      value => { if (!ctrl.signal.aborted) setSummary(value) },
      () => { if (!ctrl.signal.aborted) setSummary(null) },
    )
    return () => ctrl.abort()
  }, [attempt])
  if (summary === undefined) return <p role="status">{t('common.states.loading')}</p>
  if (!summary) return <div role="alert">{t('dashboard.errorTitle')} <Button onClick={() => retry(n => n + 1)}>{t('common.actions.retry')}</Button></div>
  return <Report summary={summary} />
}
