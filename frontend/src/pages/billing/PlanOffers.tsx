import { useState } from 'react'
import { useAuth } from '../../auth/useAuth'
import type { UserPlan } from '../../auth/types'
import { Button, Icon } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../../router/Link'
import { formatBytes } from '../storage/format'
import type { Plan } from './api'

function AccessRequest({ plan, username }: { plan: string; username: string }) {
  const { t } = useI18n()
  const [status, setStatus] = useState<'copied' | 'manual'>()
  const message = t('billing.request', { plan, username })
  async function copy() {
    try {
      await navigator.clipboard.writeText(message)
      setStatus('copied')
    } catch {
      setStatus('manual')
    }
  }

  return <div className="space-y-3 rounded-lg border border-border-subtle bg-surface p-5">
    <p>{t('billing.send')}</p>
    <p className="select-all type-body-sm text-ink-2">{message}</p>
    <Button onClick={copy}>{t('billing.copy')}</Button>
    {status && <p role="status">{t('billing.' + status)}</p>}
  </div>
}

export function PlanOffers({ plans, active }: { plans: Plan[]; active?: UserPlan }) {
  const { t, locale } = useI18n()
  const { user } = useAuth()
  const [selected, select] = useState<UserPlan>()
  const format = new Intl.NumberFormat(locale)

  return <>
    <div className="plan-offers">
      {plans.map((plan) => {
        const name = t('profile.plan.' + plan.id)
        const current = active === plan.id
        const open = selected === plan.id
        return <section className="plan-offer" data-plan={plan.id} key={plan.id}>
          <svg aria-hidden="true" viewBox="0 0 120 90" className="plan-orbits" fill="none" stroke="currentColor">
            {[24, 34, 44, 54, 64].map((r) =>
              <circle key={r} cx="84" cy="24" r={r} opacity=".28" />)}
            <path pathLength="1" strokeWidth="2" d="M5 84Q49 81 63 48T112 8" />
            <circle cx="63" cy="48" r="4" fill="currentColor" />
          </svg>
          <h3 className="type-h2">{name}</h3>
          <p className="plan-pitch type-body-sm">{t('billing.' + plan.id + 'Info')}</p>
          <div>
            <strong className="plan-number plan-figure">{format.format(plan.daily_tokens)}</strong>
            <p className="type-body-sm">{t('billing.daily_tokens')}</p>
          </div>
          <dl className="space-y-2 type-body-sm">
            {([
              ['storage_bytes', formatBytes(plan.storage_bytes, locale)],
              ['extra_chats', format.format(plan.extra_chats)],
              ['model_class', t('billing.' + plan.model_class)],
            ]).map(([key, value]) => <div key={key} className="flex flex-wrap justify-between gap-x-2">
              <dt>{t('billing.' + key)}</dt><dd className="font-semibold">{value}</dd>
            </div>)}
          </dl>
          {current ? <span className="plan-action"><Icon name="check" size={20} />{t('billing.current')}</span>
            : !user ? <Link className="plan-action focus-ring" to="/register">
              {plan.id === 'free' ? t('billing.start') : t('billing.choose', { plan: name })}
            </Link> : plan.id !== 'free' && <button className="plan-action focus-ring" aria-expanded={open}
              onClick={() => select(open ? undefined : plan.id)}>
              {t('billing.choose', { plan: name })}<Icon name="chevronDown" size={20} />
            </button>}
          {user && open && !current && <AccessRequest key={locale} plan={name} username={user.username} />}
        </section>
      })}
    </div>
  </>
}
