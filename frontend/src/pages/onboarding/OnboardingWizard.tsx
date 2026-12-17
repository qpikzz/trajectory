import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../../i18n/useI18n'
import type {
  OnboardingAnswers,
  OnboardingCatalogs,
} from '../../onboarding/types'
import { LIMITS, type FieldErrors } from '../../onboarding/validation'
import { Button, ProgressBar } from '../../components/ui'
import { OptionGroup } from '../../components/onboarding/OptionGroup'
import { TextField } from '../../components/onboarding/TextField'
import { stages, stageOf } from '../../onboarding/route'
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
  onBack: () => void
  onNext: () => void
}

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
  onBack,
  onNext,
}: OnboardingWizardProps) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const headingRef = useRef<HTMLHeadingElement>(null)
  const stage = stageOf(step)
  const [expanded, setExpanded] = useState(false)
  const title = t('onboarding.route.' + ['about', 'choose', 'rhythm'][stage])

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
    headingRef.current?.closest('main')?.scrollIntoView?.({ block: 'start' })
  }, [stage])

  const selectedIds = answers.interest_area_ids
  const customInterest = (answers.custom_interest ?? '').normalize('NFKC').trim()
  const customCount = charCount(customInterest) > 0 ? 1 : 0
  const totalInterests = selectedIds.length + customCount
  const atLimit = totalInterests >= LIMITS.interestMax

  const search = query.trim().normalize('NFKC').toLocaleLowerCase()
  const featured = ['math', 'cs_it', 'ai_data', 'art_design', 'languages', 'economics_finance']
  const areas = catalogs.interest_areas.filter(area => expanded
    ? t(area.name_key).toLocaleLowerCase().includes(search) || area.slug.includes(search)
    : catalogs.interest_areas.length <= 6 || featured.includes(area.slug) || selectedIds.includes(area.id))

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

  function renderStage() {
    if (stage === 0) {
      return <>
        <OptionGroup
          legend={t('onboarding.steps.who.title')}
          name="who_type"
          options={whoOptions}
          value={answers.who_type}
          error={errors.who_type ? t(errors.who_type) : undefined}
          onChange={(value) => {
            onAnswersChange({
              who_type: value,
              who_other: value === 'other' ? answers.who_other : null,
            })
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
        <OptionGroup
          legend={t('onboarding.steps.studyStatus.title')}
          name="study_status"
          options={studyStatusOptions}
          value={answers.study_status}
          error={errors.study_status ? t(errors.study_status) : undefined}
          onChange={(value) => onAnswersChange({ study_status: value })}
        />
        <details open={Boolean(errors.study_comment || answers.study_comment)}>
          <summary>{t('onboarding.steps.studyStatus.commentLabel')}</summary>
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
        </details>
      </>
    }

    if (stage === 1) {
      return <>
        <section className="grid gap-3" aria-invalid={errors.interest_area_ids ? true : undefined}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="type-body font-semibold">{t('onboarding.steps.interests.title')}</h3>
            <span className="type-caption text-ink-muted" aria-live="polite">
              {t('onboarding.steps.interests.selected', { count: totalInterests, max: LIMITS.interestMax })}
            </span>
          </div>
          {expanded && <TextField label={t('onboarding.steps.interests.searchLabel')}
            value={query} placeholder={t('onboarding.steps.interests.searchPlaceholder')} onChange={setQuery} />}
          <div className="route-chips">
            {areas.map(area => {
              const selected = selectedIds.includes(area.id)
              const name = t(area.name_key)
              return <button type="button" className="focus-ring" key={area.id}
                aria-pressed={selected} disabled={!selected && atLimit}
                aria-label={selected ? t('onboarding.steps.interests.remove', { name }) : name}
                onClick={() => toggleInterest(area.id)}>
                <span aria-hidden="true">{selected ? '✓' : '+'}</span>{name}
              </button>
            })}
          </div>
          {!areas.length && <p role="status">{t('onboarding.steps.interests.noResults')}</p>}
          {errors.interest_area_ids && <p role="alert" className="type-body-sm text-error">{t(errors.interest_area_ids)}</p>}
          <div className="flex flex-wrap justify-between gap-2">
            <button type="button" aria-expanded={expanded} className="focus-ring"
              onClick={() => { setExpanded(!expanded); setQuery('') }}>
              {t(expanded ? 'onboarding.route.collapse' : 'onboarding.route.browse')}
            </button>
            {totalInterests > 0 && <button type="button" className="focus-ring" onClick={() =>
              onAnswersChange({ interest_area_ids: [], custom_interest: null, primary_interest_area_id: null })}>
              {t('onboarding.steps.interests.clear')}
            </button>}
          </div>
          {atLimit && <p role="status" className="type-caption text-ink-muted">
            {t('onboarding.steps.interests.limit', { max: LIMITS.interestMax })}
          </p>}
          {(!atLimit || customInterest) && <details open={Boolean(errors.custom_interest || customInterest)}>
            <summary>{t('onboarding.steps.interests.customLabel')}</summary>
            <TextField label={t('onboarding.steps.interests.customLabel')}
              value={answers.custom_interest ?? ''} maxLength={LIMITS.customInterest}
              placeholder={t('onboarding.steps.interests.customPlaceholder')}
              error={errors.custom_interest ? t(errors.custom_interest) : undefined}
              onChange={value => onAnswersChange({ custom_interest: value })} />
          </details>}
        </section>
        {primaryOptions.length > 1 && <OptionGroup
          legend={t('onboarding.steps.primary.title')}
          name="primary_interest_area_id" options={primaryOptions}
          value={answers.primary_interest_area_id}
          error={errors.primary_interest_area_id ? t(errors.primary_interest_area_id) : undefined}
          onChange={value => onAnswersChange({ primary_interest_area_id: value })} />}
        <TextField label={t('onboarding.steps.goal.title')}
          value={answers.goal_text ?? ''} placeholder={t('onboarding.steps.goal.placeholder')}
          optional={t('onboarding.steps.goal.optional')} multiline rows={2} maxLength={LIMITS.goal}
          error={errors.goal_text ? t(errors.goal_text) : undefined}
          onChange={value => onAnswersChange({ goal_text: value, goal_source: 'user' })} />
        <div className="route-preview">
          <strong>{t('onboarding.route.goal')}</strong>
          <p>{answers.goal_text?.trim() || t('onboarding.route.preview')}</p>
        </div>
      </>
    }

    return <>
      <OptionGroup
        legend={t('onboarding.steps.studyTime.title')}
        name="study_time"
        options={studyTimeOptions}
        value={answers.study_time}
        error={errors.study_time ? t(errors.study_time) : undefined}
        onChange={(value) => onAnswersChange({ study_time: value })}
      />
      <OptionGroup
        legend={t('onboarding.steps.tone.title')}
        name="tone"
        options={toneOptions}
        value={answers.tone}
        error={errors.tone ? t(errors.tone) : undefined}
        onChange={(value) => onAnswersChange({ tone: value })}
      />
      <details open={errors.extra_info || answers.extra_info ? true : undefined}>
        <summary>{t('onboarding.route.more')}</summary>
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
      </details>
    </>
  }

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-3">
          <p className="type-caption text-ink-muted">
            {t('onboarding.progress', {
              current: stage + 1,
              total: stages.length,
            })}
          </p>
          <p aria-live="polite" className="type-caption text-ink-muted">
            {saved ? t('onboarding.save.saved') : saving ? t('onboarding.save.saving') : ''}
          </p>
        </div>
        <ProgressBar
          value={stage + 1}
          max={stages.length}
          label={t('onboarding.title')}
          showValue={false}
        />
      </div>

      <div key={stage} className="route-stage" inert={saving}>
        <h2 ref={headingRef} tabIndex={-1}>{title}</h2>
        {renderStage()}
      </div>

      {formError ? (
        <p role="alert" className="type-body-sm text-error">
          {t(formError)}
        </p>
      ) : null}

      <div className="flex flex-wrap justify-between gap-3 border-t border-border-subtle pt-4">
        <Button
          variant="ghost"
          onClick={onBack}
          disabled={stage === 0 || saving}
        >
          {t('onboarding.actions.back')}
        </Button>
        <Button
          onClick={onNext}
          loading={saving}
          disabled={overLimit || saving}
        >
          {stage === stages.length - 1
            ? t('onboarding.actions.review')
            : t('onboarding.actions.next')}
        </Button>
      </div>
    </div>
  )
}
