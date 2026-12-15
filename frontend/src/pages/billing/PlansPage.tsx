import { useEffect, useState } from 'react'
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
    <table className="hidden w-full table-fixed border-collapse text-left tabular-nums xl:table">
      <caption className="sr-only">{t('billing.compare')}</caption>
      <thead>
        <tr>
          <th scope="col" className="w-2/5 p-4 type-body-sm font-medium text-ink-2">{t('billing.compare')}</th>
          {plans.map(({ id }) => <th key={id} scope="col"
            className={cn('p-4 type-h4', id === active && 'rounded-t-sm bg-teal-500 text-ink-on-teal')}>
            {t('profile.plan.' + id)}
            {active === id && <span className="mt-1 block type-caption">{t('billing.current')}</span>}
          </th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((key) => <tr key={key} className="border-t border-border-subtle">
          <th scope="row" className="p-4 type-body-sm font-medium text-ink-2">{t('billing.' + key)}</th>
          {plans.map((plan) => <td key={plan.id} className={cn('p-4 type-body-sm',
            plan.id === active && 'bg-teal-100 font-semibold')}>{value(plan, key)}</td>)}
        </tr>)}
      </tbody>
    </table>
    <div className="divide-y divide-border xl:hidden">
      {plans.map((plan) => <section key={plan.id} className="space-y-4 py-5">
        <h2 className="flex flex-wrap items-center gap-3 type-h3">
          {t('profile.plan.' + plan.id)}
          {active === plan.id && <span className="rounded-sm bg-teal-100 px-2 py-1 type-caption text-teal-500">
            {t('billing.current')}
          </span>}
        </h2>
        <dl className="space-y-3">
          {rows.map((key) => <div key={key} className="flex flex-wrap justify-between gap-x-4 gap-y-1">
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
  const { usage, reset } = data
  const meters = [
    { key: 'daily_tokens', used: usage.tokens_used, limit: usage.tokens_limit },
    { key: 'storage_bytes', used: usage.storage_used_bytes, limit: usage.storage_limit_bytes },
    { key: 'extra_chats', used: usage.extra_chats_used, limit: usage.extra_chats_limit },
  ]
  const format = (key: string, value: number) =>
    key === 'storage_bytes' ? formatBytes(value, locale) : new Intl.NumberFormat(locale).format(value)

  return <section className="space-y-4 border-y border-border py-5">
    <h2 className="type-h3">{t('billing.yourPlan', { plan: t('profile.plan.' + data.plan) })}</h2>
    <div className="grid gap-5 lg:grid-cols-3">
      {meters.map(({ key, used, limit }) => <div key={key} className="min-w-0 space-y-2">
        <p className="type-body-sm text-ink-2">{t('billing.' + key)}</p>
        {used === null || limit === null ? <p>{t('chat.usage.ownKey')}</p> : <>
          <p className="type-h4 tabular-nums">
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
  const [matrix, setMatrix] = useState<Awaited<ReturnType<typeof getMatrix>> | null>()
  const [summary, setSummary] = useState<MyPlan | null>()
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void getMatrix(signal).then(
      (result) => { if (!signal.aborted) setMatrix(result) },
      () => { if (!signal.aborted) setMatrix(null) },
    )
    if (userId) {
      void getMyPlan(signal).then((result) => {
        if (signal.aborted) return
        setSummary(result)
        updatePlan(userId, result.plan)
      }, () => { if (!signal.aborted) setSummary(null) })
    }
    return () => controller.abort()
  }, [retry, userId, updatePlan])

  return <div className="min-w-0 space-y-6 text-ink">
    <header className="space-y-2">
      <h1 className="type-h2">{t('app.sections.plans')}</h1>
      {matrix && <p className="flex items-center gap-2 type-body-sm text-ink-2">
        <Icon name="clock" size={16} />{t('billing.payment')}
      </p>}
    </header>
    {matrix === undefined || (userId && summary === undefined)
      ? <p role="status">{t('common.states.loading')}</p> : null}
    {summary && <Usage data={summary} />}
    {matrix === null || summary === null ? <div className="space-y-3">
      <p role="alert" className="text-error">{t(matrix === null ? 'billing.invalidConfig' : 'billing.usageError')}</p>
      <Button variant="secondary" onClick={() => {
        setMatrix(undefined)
        setSummary(undefined)
        setRetry((n) => n + 1)
      }}>{t('common.actions.retry')}</Button>
    </div> : null}
    {matrix && <div className="rounded-md border border-border-subtle bg-surface px-4 xl:p-4">
      <Comparison plans={matrix.plans} active={summary?.plan} />
    </div>}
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
