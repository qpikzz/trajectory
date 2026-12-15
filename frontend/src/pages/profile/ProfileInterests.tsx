import { Card, Icon } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../../router/Link'
import type { Interest } from './api'
import { interestLabel } from './visuals'

export function ProfileInterests({ interests }: { interests: Interest[] }) {
  const { t } = useI18n()

  return (
    <Card className="study-panel space-y-4 border border-border">
      <div>
        <h2 className="type-h3 text-ink">{t('profile.interests.title')}</h2>
        <p className="mt-1 type-body-sm text-ink-2">{t('profile.interests.description')}</p>
      </div>
      {interests.length === 0 ? (
        <p className="type-body-sm text-ink-2">{t('profile.interests.empty')}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {interests.map((interest) => (
            <li key={interest.interest_area_id}>
              <span
                className={
                  'inline-flex min-h-8 items-center gap-1.5 rounded-pill px-3 type-caption ' +
                  (interest.is_primary ? 'bg-teal-500 text-ink-on-teal' : 'bg-teal-100 text-teal-500')
                }
              >
                {interest.is_primary ? <Icon name="star" size={16} /> : null}
                {interestLabel(interest, t)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <Link
        to="/onboarding"
        className="focus-ring inline-flex min-h-9 items-center gap-1 type-body-sm font-medium text-teal-500 underline-offset-4 hover:underline"
      >
        {t('profile.interests.edit_in_onboarding')}
      </Link>
    </Card>
  )
}
