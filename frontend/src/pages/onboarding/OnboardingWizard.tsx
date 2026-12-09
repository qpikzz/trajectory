import { useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '../../i18n/useI18n'
import type {
  OnboardingAnswers,
  OnboardingCatalogs,
} from '../../onboarding/types'
import { LIMITS, type FieldErrors } from '../../onboarding/validation'
import { Button, Icon, ProgressBar } from '../../components/ui'
import { OptionGroup } from '../../components/onboarding/OptionGroup'
import { TextField } from '../../components/onboarding/TextField'
import { cn } from '../../lib/cn'
import { charCount } from '../../lib/text'

interface OnboardingWizardProps {
  catalogs: OnboardingCatalogs
  answers: OnboardingAnswers
  step: number
  errors: FieldErrors
  saving: boolean
  saved: boolean
  overLimit: boolean
  formError?: string
  onAnswersChange: (patch: Partial<OnboardingAnswers>) => void
  onAnswerSelect: (patch: Partial<OnboardingAnswers>) => void
  onBack: () => void
  onNext: () => void
}

const INTEREST_GROUPS = ['stem', 'humanities', 'creative', 'practical'] as const
const STEP_KEYS = [
  'who',
  'interests',
  'primary',
  'goal',
  'studyTime',
  'studyStatus',
  'tone',
  'extra',
] as const

export function OnboardingWizard({
  catalogs,
  answers,
  step,
  errors,
  saving,
  saved,
  overLimit,
  formError,
  onAnswersChange,
  onAnswerSelect,
  onBack,
  onNext,
}: OnboardingWizardProps) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const headingRef = useRef<HTMLHeadingElement>(null)
  const stepKey = STEP_KEYS[step - 1] ?? 'who'
  const stepTitle = t(`onboarding.steps.${stepKey}.title`)

  useEffect(() => {
    headingRef.current?.focus()
  }, [step])

  const selectedIds = answers.interest_area_ids
  const autoAdvance = step === 3 || step === 5 || step === 7
    || (step === 1 && answers.who_type !== 'other')
  const autoAdvanceAnswered = step === 1
    ? !!answers.who_type
    : step === 3
      ? selectedIds.length <= 1
        || (!!answers.primary_interest_area_id
          && selectedIds.includes(answers.primary_interest_area_id))
      : step === 5
        ? !!answers.study_time
        : step === 7
          ? !!answers.tone
          : false
  const customInterest = (answers.custom_interest ?? '').normalize('NFKC').trim()
  const customCount = charCount(customInterest) > 0 ? 1 : 0
  const totalInterests = selectedIds.length + customCount
  const atLimit = totalInterests >= LIMITS.interestMax
  const showNext = !autoAdvance || autoAdvanceAnswered

  const filteredGroups = useMemo(() => {
    const normalized = query.normalize('NFKC').trim().toLocaleLowerCase()
    return INTEREST_GROUPS.map((group) => ({
      group,
      areas: catalogs.interest_areas.filter((area) => {
        if (area.group !== group) return false
        if (!normalized) return true
        return t(area.name_key).toLocaleLowerCase().includes(normalized)
          || area.slug.includes(normalized)
      }),
    })).filter((item) => item.areas.length > 0)
  }, [catalogs.interest_areas, query, t])

  const whoOptions = catalogs.who_types.map((item) => ({
    id: item.id,
    label: t(item.name_key),
  }))
  const studyTimeOptions = catalogs.study_times.map((item) => ({
    id: item.id,
    label: t(item.label_key),
  }))
  const studyStatusOptions = catalogs.study_statuses.map((item) => ({
    id: item.id,
    label: t(item.label_key),
  }))
  const toneOptions = catalogs.tones.map((item) => ({
    id: item.id,
    label: t(item.label_key),
  }))

  const primaryOptions = catalogs.interest_areas
    .filter((area) => selectedIds.includes(area.id))
    .map((area) => ({ id: area.id, label: t(area.name_key) }))

  function toggleInterest(id: string) {
    const selected = selectedIds.includes(id)
    if (selected) {
      const next = selectedIds.filter((item) => item !== id)
      onAnswersChange({
        interest_area_ids: next,
        primary_interest_area_id: next.length === 1
          ? next[0]
          : answers.primary_interest_area_id === id
            ? null
            : answers.primary_interest_area_id,
      })
      return
    }
    if (atLimit) return
    const next = [...selectedIds, id]
    onAnswersChange({
      interest_area_ids: next,
      primary_interest_area_id: next.length === 1
        ? next[0]
        : answers.primary_interest_area_id,
    })
  }

  function renderStep() {
    if (step === 1) {
      return (
        <div className="grid gap-5">
          <OptionGroup
            legend={t('onboarding.steps.who.title')}
            hint={t('onboarding.steps.who.hint')}
            name="who_type"
            options={whoOptions}
            value={answers.who_type}
            error={errors.who_type ? t(errors.who_type) : undefined}
            hideLegend
            onChange={(value) => {
              const patch = {
                who_type: value,
                who_other: value === 'other' ? answers.who_other : null,
              }
              if (value === 'other') onAnswersChange(patch)
              else onAnswerSelect(patch)
            }}
          />
          {answers.who_type === 'other' ? (
            <TextField
              label={t('onboarding.steps.who.otherLabel')}
              value={answers.who_other ?? ''}
              placeholder={t('onboarding.steps.who.otherPlaceholder')}
              hint={t('onboarding.steps.who.otherHint', { max: LIMITS.whoOther })}
              error={errors.who_other ? t(errors.who_other) : undefined}
              onChange={(value) => onAnswersChange({ who_other: value })}
            />
          ) : null}
        </div>
      )
    }

    if (step === 2) {
      const selectedAreas = catalogs.interest_areas.filter((area) => selectedIds.includes(area.id))
      const hasSelection = totalInterests > 0
      return (
        <div className="grid gap-5">
          <p className="type-body-sm text-ink-muted">
            {t('onboarding.steps.interests.hint', { max: LIMITS.interestMax })}
          </p>
          <div className="grid gap-3 border-b border-border-subtle pb-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="grid gap-1">
                <p className="type-body-sm font-semibold text-ink">
                  {t('onboarding.steps.interests.selectedTitle')}
                </p>
                <p className="type-caption text-ink-muted" aria-live="polite">
                  {t('onboarding.steps.interests.selected', {
                    count: totalInterests,
                    max: LIMITS.interestMax,
                  })}
                </p>
              </div>
              {hasSelection ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onAnswersChange({
                    interest_area_ids: [],
                    custom_interest: null,
                    primary_interest_area_id: null,
                  })}
                >
                  {t('onboarding.steps.interests.clear')}
                </Button>
              ) : null}
            </div>
            <ProgressBar
              value={totalInterests}
              max={LIMITS.interestMax}
              label={t('onboarding.steps.interests.selectedTitle')}
              showValue={false}
            />
            {hasSelection ? (
              <ul className="flex flex-wrap gap-x-5 gap-y-1">
                {selectedAreas.map((area) => (
                  <li key={area.id}>
                    <button
                      type="button"
                      onClick={() => toggleInterest(area.id)}
                      aria-label={t('onboarding.steps.interests.remove', {
                        name: t(area.name_key),
                      })}
                      className="motion-standard focus-ring inline-flex min-h-9 max-w-full items-center gap-1 type-body-sm font-medium text-teal-500 hover:text-primary-hover hover:underline"
                    >
                      <span className="truncate">{t(area.name_key)}</span>
                      <Icon name="close" size={16} />
                    </button>
                  </li>
                ))}
                {customInterest ? (
                  <li>
                    <button
                      type="button"
                      onClick={() => onAnswersChange({ custom_interest: null })}
                      aria-label={t('onboarding.steps.interests.remove', {
                        name: customInterest,
                      })}
                      className="motion-standard focus-ring inline-flex min-h-9 max-w-full items-center gap-1 type-body-sm font-medium text-teal-500 hover:text-primary-hover hover:underline"
                    >
                      <span className="truncate">{customInterest}</span>
                      <Icon name="close" size={16} />
                    </button>
                  </li>
                ) : null}
              </ul>
            ) : (
              <p className="type-body-sm text-ink-muted">
                {t('onboarding.steps.interests.selectedEmpty')}
              </p>
            )}
            {atLimit ? (
              <p role="status" className="type-caption text-warning">
                {t('onboarding.steps.interests.limit', { max: LIMITS.interestMax })}
              </p>
            ) : null}
          </div>
          <TextField
            label={t('onboarding.steps.interests.searchLabel')}
            value={query}
            placeholder={t('onboarding.steps.interests.searchPlaceholder')}
            onChange={setQuery}
          />
          {errors.interest_area_ids ? (
            <p role="alert" className="type-body-sm text-error">
              {t(errors.interest_area_ids)}
            </p>
          ) : null}
          <div className="grid gap-5">
            {filteredGroups.map(({ group, areas }, index) => {
              const groupSelected = areas.filter((area) => selectedIds.includes(area.id)).length
              const headingId = `interest-group-${group}`
              return (
                <section
                  key={group}
                  aria-labelledby={headingId}
                  className={cn('grid gap-3', index > 0 && 'border-t border-border-subtle pt-5')}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 id={headingId} className="type-body font-semibold text-ink">
                      {t(`catalog.interest_group.${group}`)}
                    </h3>
                    {groupSelected > 0 ? (
                      <span className="type-caption font-semibold text-teal-500">
                        {t('onboarding.steps.interests.groupCount', { count: groupSelected })}
                      </span>
                    ) : null}
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {areas.map((area) => {
                      const selected = selectedIds.includes(area.id)
                      return (
                        <button
                          key={area.id}
                          type="button"
                          aria-pressed={selected}
                          disabled={!selected && atLimit}
                          onClick={() => toggleInterest(area.id)}
                          className={cn(
                            'motion-standard focus-ring flex min-h-11 items-center gap-2.5 rounded-sm border px-3 py-2 text-left type-body-sm',
                            selected
                              ? 'border-teal-500 bg-teal-100 font-medium text-ink'
                              : 'border-border-subtle bg-transparent text-ink-2 hover:border-teal-500 hover:bg-teal-100/60 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50',
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              'flex size-4 shrink-0 items-center justify-center rounded-xs border',
                              selected
                                ? 'border-teal-500 bg-teal-500 text-ink-on-teal'
                                : 'border-border-subtle',
                            )}
                          >
                            {selected ? <Icon name="check" size={16} /> : null}
                          </span>
                          <span className="min-w-0 flex-1 break-words">{t(area.name_key)}</span>
                        </button>
                      )
                    })}
                  </div>
                </section>
              )
            })}
            {filteredGroups.length === 0 ? (
              <div className="py-6 text-center">
                <p className="type-body text-ink">{t('onboarding.steps.interests.noResults')}</p>
                <p className="mt-1 type-body-sm text-ink-muted">
                  {t('onboarding.steps.interests.noResultsHint')}
                </p>
              </div>
            ) : null}
          </div>
          <div className="border-t border-border-subtle pt-5">
            <TextField
              label={t('onboarding.steps.interests.customLabel')}
              value={answers.custom_interest ?? ''}
              placeholder={t('onboarding.steps.interests.customPlaceholder')}
              hint={t('onboarding.steps.interests.customHint', {
                max: LIMITS.interestMax,
                maxLength: LIMITS.customInterest,
              })}
              error={errors.custom_interest ? t(errors.custom_interest) : undefined}
              onChange={(value) => onAnswersChange({ custom_interest: value })}
            />
          </div>
        </div>
      )
    }

    if (step === 3) {
      const onlyCustom = selectedIds.length === 0
      return (
        <div className="grid gap-5">
          <p className="type-body-sm text-ink-muted">
            {t('onboarding.steps.primary.hint')}
          </p>
          {selectedIds.length === 1 ? (
            <p className="rounded-sm border border-border-subtle bg-bg-raised p-4 type-body-sm text-ink-2">
              {t('onboarding.steps.primary.single')}
            </p>
          ) : null}
          {onlyCustom ? (
            <p className="rounded-sm border border-border-subtle bg-bg-raised p-4 type-body-sm text-ink-2">
              {t('onboarding.steps.primary.customOnly')}
            </p>
          ) : null}
          {primaryOptions.length > 1 ? (
            <OptionGroup
              legend={t('onboarding.steps.primary.title')}
              name="primary_interest_area_id"
              options={primaryOptions}
              value={answers.primary_interest_area_id}
              error={errors.primary_interest_area_id
                ? t(errors.primary_interest_area_id)
                : undefined}
              hideLegend
              onChange={(value) => onAnswerSelect({
                primary_interest_area_id: value,
              })}
            />
          ) : null}
        </div>
      )
    }

    if (step === 4) {
      return (
        <div className="grid gap-5">
          <p className="type-body-sm text-ink-muted">
            {t('onboarding.steps.goal.hint')}
          </p>
          <TextField
            label={t('onboarding.steps.goal.title')}
            value={answers.goal_text ?? ''}
            placeholder={t('onboarding.steps.goal.placeholder')}
            optional={t('onboarding.steps.goal.optional')}
            multiline
            maxLength={LIMITS.goal}
            error={errors.goal_text ? t(errors.goal_text) : undefined}
            onChange={(value) => onAnswersChange({ goal_text: value, goal_source: 'user' })}
          />
          {charCount(answers.goal_text ?? '') === 0 ? (
            <p className="type-caption text-ink-muted">
              {t('onboarding.steps.goal.undefined')}
            </p>
          ) : null}
        </div>
      )
    }

    if (step === 5) {
      return (
        <OptionGroup
          legend={t('onboarding.steps.studyTime.title')}
          hint={t('onboarding.steps.studyTime.hint')}
          name="study_time"
          options={studyTimeOptions}
          value={answers.study_time}
          error={errors.study_time ? t(errors.study_time) : undefined}
          hideLegend
          onChange={(value) => onAnswerSelect({ study_time: value })}
        />
      )
    }

    if (step === 6) {
      return (
        <div className="grid gap-5">
          <OptionGroup
            legend={t('onboarding.steps.studyStatus.title')}
            hint={t('onboarding.steps.studyStatus.hint')}
            name="study_status"
            options={studyStatusOptions}
            value={answers.study_status}
            error={errors.study_status ? t(errors.study_status) : undefined}
            hideLegend
            onChange={(value) => onAnswersChange({ study_status: value })}
          />
          <TextField
            label={t('onboarding.steps.studyStatus.commentLabel')}
            value={answers.study_comment ?? ''}
            placeholder={t('onboarding.steps.studyStatus.commentPlaceholder')}
            hint={t('onboarding.steps.studyStatus.commentHint', {
              max: LIMITS.studyComment,
            })}
            optional={t('onboarding.steps.goal.optional')}
            multiline
            maxLength={LIMITS.studyComment}
            error={errors.study_comment ? t(errors.study_comment) : undefined}
            onChange={(value) => onAnswersChange({ study_comment: value })}
          />
        </div>
      )
    }

    if (step === 7) {
      return (
        <OptionGroup
          legend={t('onboarding.steps.tone.title')}
          hint={t('onboarding.steps.tone.hint')}
          name="tone"
          options={toneOptions}
          value={answers.tone}
          error={errors.tone ? t(errors.tone) : undefined}
          hideLegend
          onChange={(value) => onAnswerSelect({ tone: value })}
        />
      )
    }

    return (
      <div className="grid gap-5">
        <p className="type-body-sm text-ink-muted">
          {t('onboarding.steps.extra.hint')}
        </p>
        <TextField
          label={t('onboarding.steps.extra.title')}
          value={answers.extra_info ?? ''}
          placeholder={t('onboarding.steps.extra.placeholder')}
          optional={t('onboarding.steps.extra.optional', { max: LIMITS.extraInfo })}
          multiline
          rows={6}
          maxLength={LIMITS.extraInfo}
          error={errors.extra_info ? t(errors.extra_info) : undefined}
          onChange={(value) => onAnswersChange({ extra_info: value })}
        />
      </div>
    )
  }

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-3">
          <p className="type-caption text-ink-muted">
            {t('onboarding.progress', {
              current: step,
              total: LIMITS.totalSteps,
            })}
          </p>
          <p aria-live="polite" className="type-caption text-ink-muted">
            {saved ? t('onboarding.save.saved') : saving ? t('onboarding.save.saving') : ''}
          </p>
        </div>
        <ProgressBar
          value={step}
          max={LIMITS.totalSteps}
          label={t('onboarding.title')}
          showValue={false}
        />
      </div>

      <h2 ref={headingRef} tabIndex={-1} className="type-h3">
        {stepTitle}
      </h2>

      {renderStep()}

      {formError ? (
        <p role="alert" className="type-body-sm text-error">
          {t(formError)}
        </p>
      ) : null}

      <div className="flex flex-wrap justify-between gap-3 border-t border-border-subtle pt-4">
        <Button
          variant="ghost"
          onClick={onBack}
          disabled={step === 1 || saving}
        >
          {t('onboarding.actions.back')}
        </Button>
        {showNext ? (
          <Button
            onClick={onNext}
            loading={saving}
            disabled={overLimit || saving}
          >
            {step === LIMITS.totalSteps
              ? t('onboarding.actions.review')
              : t('onboarding.actions.next')}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
