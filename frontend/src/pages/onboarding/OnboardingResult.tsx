import { useI18n } from '../../i18n/useI18n'
import type { OnboardingSummary } from '../../onboarding/types'
import { Button } from '../../components/ui'

interface OnboardingResultProps {
  summary: OnboardingSummary
  completed: boolean
  busy?: boolean
  error?: string
  onEdit?: (step: number) => void
  onComplete?: () => void
  onContinue?: () => void
}

function formatDate(value: string | null, locale: string): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date)
}

export function OnboardingResult({
  summary,
  completed,
  busy = false,
  error,
  onEdit,
  onComplete,
  onContinue,
}: OnboardingResultProps) {
  const { t, locale } = useI18n()
  const completedAt = formatDate(summary.completed_at, locale)

  return (
    <div className="flex flex-col gap-5">
      <p className="type-body text-ink-2">
        {t(completed ? 'onboarding.result.completedHint' : 'onboarding.result.completeHint')}
      </p>

      <section className="rounded-sm border border-border-subtle bg-bg-raised p-4">
        <div className="mb-2 flex items-start justify-between gap-3">
          <h3 className="type-body font-medium text-ink">
            {t('onboarding.result.goal')}
          </h3>
          {onEdit ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => onEdit(4)}
            >
              {t('onboarding.actions.edit')}
            </Button>
          ) : null}
        </div>
        <p className="type-body text-ink-2">
          {summary.goal.status === 'defined' && summary.goal.text
            ? summary.goal.text
            : t('onboarding.result.goalUndefined')}
        </p>
      </section>

      <section className="rounded-sm border border-border-subtle bg-bg-raised p-4">
        <div className="mb-2 flex items-start justify-between gap-3">
          <h3 className="type-body font-medium text-ink">
            {t('onboarding.result.interests')}
          </h3>
          {onEdit ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => onEdit(2)}
            >
              {t('onboarding.actions.edit')}
            </Button>
          ) : null}
        </div>
        {summary.interests.length > 0 ? (
          <ul className="flex flex-wrap gap-2">
            {summary.interests.map((interest) => (
              <li key={interest.interest_area_id}>
                <span className="inline-flex min-h-9 items-center gap-2 rounded-pill border border-border bg-surface px-3 type-body-sm text-ink-2">
                  {interest.name_key
                    ? t(interest.name_key)
                    : interest.custom_text ?? '—'}
                  {interest.is_primary ? (
                    <span className="rounded-pill bg-teal-100 px-2 py-0.5 type-caption text-ink">
                      {t('onboarding.result.primary')}
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="type-body text-ink-muted">{t('onboarding.result.noInterests')}</p>
        )}
      </section>

      <section className="grid gap-3 rounded-sm border border-border-subtle bg-bg-raised p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="type-body font-medium text-ink">
              {t('onboarding.result.studyTime')}
            </h3>
            <p className="type-body-sm text-ink-2">
              {summary.study_time
                ? t(`onboarding.study_time.${summary.study_time}`)
                : '—'}
            </p>
          </div>
          {onEdit ? (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => onEdit(5)}>
              {t('onboarding.actions.edit')}
            </Button>
          ) : null}
        </div>
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="type-body font-medium text-ink">
              {t('onboarding.result.studyStatus')}
            </h3>
            <p className="type-body-sm text-ink-2">
              {summary.study_status
                ? t(`onboarding.study_status.${summary.study_status}`)
                : '—'}
            </p>
          </div>
          {onEdit ? (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => onEdit(6)}>
              {t('onboarding.actions.edit')}
            </Button>
          ) : null}
        </div>
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="type-body font-medium text-ink">
              {t('onboarding.result.tone')}
            </h3>
            <p className="type-body-sm text-ink-2">
              {summary.tone ? t(`onboarding.tone.${summary.tone}`) : '—'}
            </p>
          </div>
          {onEdit ? (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => onEdit(7)}>
              {t('onboarding.actions.edit')}
            </Button>
          ) : null}
        </div>
      </section>

      {completedAt ? (
        <p className="type-caption text-ink-muted">
          {t('onboarding.result.completedAt', { date: completedAt })}
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="type-body-sm text-error">
          {t(error)}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-3">
        {!completed && onComplete ? (
          <Button size="lg" loading={busy} onClick={onComplete}>
            {t('onboarding.actions.complete')}
          </Button>
        ) : null}
        {completed && onContinue ? (
          <Button size="lg" onClick={onContinue}>
            {t('onboarding.actions.continueToApp')}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
