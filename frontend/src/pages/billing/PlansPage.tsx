import { useEffect, useId, useState } from 'react'
import { useAuth } from '../../auth/useAuth'
import type { UserPlan } from '../../auth/types'
import { BrandLogo, Button, Icon, LanguageSwitcher, ProgressBar, ThemeToggle } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { Link } from '../../router/Link'
import { formatBytes, formatDate } from '../storage/format'
import { getMatrix, getMyPlan, numericLimits, type Limit, type MyPlan, type Plan } from './api'

function Comparison({ plans, active }: { plans: Plan[]; active?: UserPlan }) {
  const { t, locale } = useI18n()
  const format = new Intl.NumberFormat(locale)
  const rows: ('model_class' | Limit)[] = ['model_class', ...numericLimits]

  function value(plan: Plan, key: typeof rows[number]) {
    if (key === 'model_class') return t('billing.' + plan.model_class)
    return key.endsWith('_bytes') ? formatBytes(plan[key], locale) : format.format(plan[key])
  }

  return <>
    <table className="hidden w-full table-fixed border-collapse text-left tabular-nums @5xl:table">
      <caption className="sr-only">{t('billing.compare')}</caption>
      <thead>
        <tr>
          <th scope="col" className="w-2/5 px-4 py-2.5 type-body-sm font-medium text-ink-2">{t('billing.metric')}</th>
          {plans.map(({ id }) => <th key={id} scope="col"
            className={cn('px-4 py-3 type-h3', id === active && 'rounded-t-md bg-teal-500 text-ink-on-teal')}>
            {t('profile.plan.' + id)}
            {active === id && <span className="mt-1 block type-caption">{t('billing.current')}</span>}
          </th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((key) => <tr key={key} className="border-t border-border-subtle odd:bg-bg-raised">
          <th scope="row" className="px-4 py-2.5 type-body-sm font-medium text-ink-2">{t('billing.' + key)}</th>
          {plans.map((plan) => <td key={plan.id} className={cn('px-4 py-2.5 type-body-sm',
            plan.id === active && 'bg-teal-100 font-semibold')}>{value(plan, key)}</td>)}
        </tr>)}
      </tbody>
    </table>
    <div className="grid gap-4 @xl:grid-cols-2 @3xl:grid-cols-3 @5xl:hidden">
      {plans.map((plan) => <section key={plan.id} className={cn(
        'min-w-0 overflow-hidden rounded-lg border bg-surface shadow-1',
        active === plan.id ? 'border-teal-500' : 'border-border-subtle',
      )}>
        <h3 className={cn('flex min-h-14 flex-wrap items-center gap-3 border-b border-border-subtle px-4 py-3 type-h3',
          active === plan.id && 'bg-teal-100')}>
          {t('profile.plan.' + plan.id)}
          {active === plan.id && <span className="rounded-sm bg-teal-100 px-2 py-1 type-caption text-teal-500">
            {t('billing.current')}
          </span>}
        </h3>
        <dl className="divide-y divide-border-subtle px-4">
          {rows.map((key) => <div key={key} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5">
            <dt className="type-body-sm text-ink-2">{t('billing.' + key)}</dt>
            <dd className="type-body-sm font-medium tabular-nums">{value(plan, key)}</dd>
          </div>)}
        </dl>
      </section>)}
    </div>
  </>
}

function Usage({ data }: { data: MyPlan }) {
  const { t, locale } = useI18n()
  const headingId = useId()
  const { usage, reset } = data
  const meters = [
    { key: 'daily_tokens', used: usage.tokens_used, limit: usage.tokens_limit },
    { key: 'storage_bytes', used: usage.storage_used_bytes, limit: usage.storage_limit_bytes },
    { key: 'extra_chats', used: usage.extra_chats_used, limit: usage.extra_chats_limit },
  ]
  const format = (key: string, value: number) =>
    key === 'storage_bytes' ? formatBytes(value, locale) : new Intl.NumberFormat(locale).format(value)

  return <section aria-labelledby={headingId} className="space-y-3">
    <h2 id={headingId} className="type-h3">{t('billing.yourPlan', { plan: t('profile.plan.' + data.plan) })}</h2>
    <div className="grid divide-y divide-border-subtle rounded-lg border border-border-subtle bg-surface px-4 shadow-1 @3xl:grid-cols-3 @3xl:divide-x @3xl:divide-y-0 @3xl:px-0">
      {meters.map(({ key, used, limit }) => <div key={key} className="min-w-0 space-y-2 py-3 @3xl:p-5">
        <p className="flex items-center gap-2 type-body-sm text-ink-2">
          <Icon name={key === 'storage_bytes' ? 'storage' : key === 'extra_chats' ? 'chat' : 'graph'} size={16} />
          {t('billing.' + key)}
        </p>
        {used === null || limit === null ? <p>{t('chat.usage.ownKey')}</p> : <>
          <p className="type-button tabular-nums">
            {t('billing.used', { used: format(key, used), limit: format(key, limit) })}
          </p>
          <ProgressBar value={used} max={limit} label={t('billing.' + key)} showValue={false} />
          {used > limit && <p className="type-caption text-error">{t('billing.overLimit')}</p>}
          {key === 'daily_tokens' && reset && <p className="type-caption text-ink-muted">
            {t('billing.reset', { time: formatDate(reset, locale) })}
          </p>}
        </>}
      </div>)}
    </div>
  </section>
}

function Content({ userId }: { userId?: string }) {
  const { t } = useI18n()
  const { updatePlan } = useAuth()
  const comparisonId = useId()
  const [matrix, setMatrix] = useState<Awaited<ReturnType<typeof getMatrix>> | null>()
  const [summary, setSummary] = useState<MyPlan | null>()
  const [matrixAttempt, retryMatrix] = useState(0)
  const [usageAttempt, retryUsage] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void getMatrix(signal).then(
      (result) => { if (!signal.aborted) setMatrix(result) },
      () => { if (!signal.aborted) setMatrix(null) },
    )
    return () => controller.abort()
  }, [matrixAttempt])

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    const { signal } = controller
    void getMyPlan(signal).then((result) => {
      if (signal.aborted) return
      setSummary(result)
      updatePlan(userId, result.plan)
    }, () => { if (!signal.aborted) setSummary(null) })
    return () => controller.abort()
  }, [usageAttempt, userId, updatePlan])

  return <div className="mx-auto @container min-w-0 max-w-dashboard space-y-5 wrap-anywhere pb-6 text-ink">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <h1 className="type-h1">{t('app.sections.plans')}</h1>
        <p className="type-body-sm text-ink-2">{t('billing.subtitle')}</p>
      </div>
      {matrix && <p className="flex max-w-full items-center gap-2 rounded-pill border border-border-subtle bg-surface px-3 py-2 type-caption text-ink-2">
        <Icon name="clock" size={16} />{t('billing.payment')}
      </p>}
    </header>
    {matrix === undefined || (userId && summary === undefined)
      ? <p role="status">{t('common.states.loading')}</p> : null}
    {summary && <Usage data={summary} />}
    {matrix === null || summary === null ? <div className="space-y-3 rounded-md border border-border-subtle bg-surface p-4">
      <div role="alert" className="space-y-1 type-body-sm text-error">
        {matrix === null && <p>{t('billing.invalidConfig')}</p>}
        {summary === null && <p>{t('billing.usageError')}</p>}
      </div>
      <Button variant="secondary" onClick={() => {
        if (matrix === null) {
          setMatrix(undefined)
          retryMatrix((n) => n + 1)
        }
        if (summary === null) {
          setSummary(undefined)
          retryUsage((n) => n + 1)
        }
      }}>{t('common.actions.retry')}</Button>
    </div> : null}
    {matrix && <section aria-labelledby={comparisonId} className="space-y-3">
      <h2 id={comparisonId} className="type-h3">{t('billing.compare')}</h2>
      <div className="@5xl:overflow-hidden @5xl:rounded-lg @5xl:border @5xl:border-border-subtle @5xl:bg-surface @5xl:p-2 @5xl:shadow-1">
        <Comparison plans={matrix.plans} active={summary?.plan} />
      </div>
    </section>}
  </div>
}

export function PlansPage() {
  const { user } = useAuth()
  if (user) return <Content key={user.id} userId={user.id} />
  return <div className="mx-auto min-h-dvh max-w-dashboard space-y-6 p-4 md:p-8">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <Link to="/" className="focus-ring rounded-sm"><BrandLogo /></Link>
      <div className="flex flex-wrap items-center gap-2"><ThemeToggle /><LanguageSwitcher /></div>
    </header>
    <main id="main-content"><Content /></main>
  </div>
}
