import type { UserPlan } from '../../auth/types'
import { useI18n } from '../../i18n/useI18n'

export function PlanBadge({ plan }: { plan: UserPlan }) {
  const { t } = useI18n()
  return plan === 'plus' || plan === 'pro' ? (
    <span className="inline-flex items-center rounded-pill bg-teal-100 px-2 py-1 type-caption font-medium text-teal-500">
      {t('profile.plan.' + plan)}
    </span>
  ) : null
}
