import { ProgressBar } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import type { LlmUsage } from './chat-api'

function formatDateTime(locale: string, iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export function LLMBudgetIndicator({ usage }: { usage: LlmUsage | null }) {
  const { locale, t } = useI18n()
  if (!usage) return null

  if (usage.tokens_limit === null || usage.tokens_remaining === null) {
    return <p className="type-caption text-ink-muted">{t('chat.usage.ownKey')}</p>
  }

  const format = new Intl.NumberFormat(locale)
  const reset = formatDateTime(locale, usage.reset_at)
  return (
    <div className="flex w-full max-w-64 flex-col gap-1">
      <span className="type-caption text-ink-2">
        {t('chat.usage.remaining', {
          remaining: format.format(usage.tokens_remaining),
          limit: format.format(usage.tokens_limit),
        })}
      </span>
      <ProgressBar
        value={usage.tokens_remaining}
        max={usage.tokens_limit}
        showValue={false}
        label={t('chat.usage.label')}
      />
      {reset ? (
        <span className="type-caption text-ink-muted">
          {t('chat.usage.reset', { time: reset })}
        </span>
      ) : null}
    </div>
  )
}

export interface LimitStateBannerProps {
  usage: LlmUsage | null
  errorKey: string | null
  resetAt: string | null
}

type LimitState = 'limit' | 'cooldown' | 'penalty' | 'rate'

export function LimitStateBanner({ usage, errorKey, resetAt }: LimitStateBannerProps) {
  const { locale, t } = useI18n()
  const cooldownActive = Boolean(usage?.cooldown_until)
  const penaltyActive = usage?.penalty_factor != null && usage.penalty_factor !== 1
  const exhausted = usage?.tokens_remaining === 0

  let state: LimitState | null = null
  if (errorKey) {
    if (errorKey === 'chat.errors.cooldown') state = 'cooldown'
    else if (errorKey === 'chat.errors.rate') state = 'rate'
    else state = 'limit'
  } else if (cooldownActive) {
    state = 'cooldown'
  } else if (penaltyActive) {
    state = 'penalty'
  } else if (exhausted) {
    state = 'limit'
  }

  if (!state) return null

  const time = state === 'cooldown'
    ? formatDateTime(locale, usage?.cooldown_until)
    : formatDateTime(locale, resetAt ?? usage?.reset_at)
  const titleKey = state === 'cooldown'
    ? 'chat.limit.cooldownTitle'
    : state === 'penalty'
      ? 'chat.limit.penaltyTitle'
      : state === 'rate'
        ? 'chat.limit.rateTitle'
        : 'chat.limit.title'
  const bodyKey = errorKey ?? (
    state === 'cooldown'
      ? 'chat.limit.cooldownBody'
      : state === 'penalty'
        ? 'chat.limit.penaltyBody'
        : state === 'rate'
          ? 'chat.limit.rateBody'
          : 'chat.errors.limit'
  )

  return (
    <div role="alert" className="space-y-1 rounded-sm bg-warning-100 p-3 text-ink">
      <p className="type-title">{t(titleKey)}</p>
      <p className="type-body-sm">
        {state === 'penalty'
          ? t(bodyKey, { factor: usage?.penalty_factor ?? 1 })
          : t(bodyKey)}
      </p>
      <p className="type-caption">
        {time
          ? t('chat.limit.reset', { time })
          : t('chat.limit.retry')}
      </p>
    </div>
  )
}
