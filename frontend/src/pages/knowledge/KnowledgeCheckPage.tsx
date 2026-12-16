import {
  useEffect,
  useId,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import {
  Button,
  Card,
  EmptyState,
  Icon,
  Input,
  ProgressBar,
  Skeleton,
} from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { Link } from '../../router/Link'
import { useRouter } from '../../router/useRouter'
import {
  completeSession,
  createSession,
  knowledgeError,
  loadAttemptDetail,
  loadAttempts,
  loadMastery,
  loadSession,
  loadTopics,
  submitAnswer,
  type AttemptDetail,
  type AttemptSummary,
  type CheckQuestion,
  type CheckSession,
  type CompleteResult,
  type KnowledgeErrorInfo,
  type MasteryUpdate,
  type QuestionOption,
  type SessionSource,
  type StoredFeedback,
  type TopicSummary,
} from './api'

const LOW_MASTERY = 0.6
const HIGH_MASTERY = 0.8
const MAX_TOPICS = 5
const ANSWER_MAX = 2000

const primaryLinkClass =
  'focus-ring inline-flex min-h-11 items-center justify-center rounded-sm bg-teal-500 px-4 type-button text-ink-on-teal hover:bg-primary-hover'
const secondaryLinkClass =
  'focus-ring inline-flex min-h-11 items-center justify-center rounded-sm border border-teal-500 bg-transparent px-4 type-button text-teal-500 hover:bg-teal-100'
const backLinkClass =
  'focus-ring inline-flex min-h-11 items-center justify-center rounded-sm px-3 type-button text-ink-2 hover:bg-bg-raised'

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value))
}

function percentNumber(value: number) {
  return Math.round(clamp01(value) * 100)
}

function formatPercent(locale: string, value: number) {
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(clamp01(value))
}

function formatDateTime(locale: string, value: string | null | undefined) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function masteryLevel(value: number): 'low' | 'medium' | 'high' {
  if (value < LOW_MASTERY) return 'low'
  if (value < HIGH_MASTERY) return 'medium'
  return 'high'
}

function masteryTone(value: number | null) {
  if (value === null) return 'text-ink-2'
  const level = masteryLevel(value)
  if (level === 'high') return 'text-success'
  if (level === 'medium') return 'text-warning'
  return 'text-coral-700'
}

function scoreTone(score: number) {
  if (score >= 1) return 'text-success'
  if (score > 0) return 'text-warning'
  return 'text-error'
}

function scoreLabelKey(score: number) {
  if (score >= 1) return 'knowledge.feedback.correct'
  if (score > 0) return 'knowledge.feedback.partial'
  return 'knowledge.feedback.incorrect'
}

function formatLabelKey(format: string) {
  return [
    'single_choice',
    'multiple_choice',
    'short_answer',
    'free_explanation',
  ].includes(format)
    ? 'knowledge.formats.' + format
    : format
}

function resolveSource(planTaskId: string | null, sourceParam: string | null): SessionSource {
  if (planTaskId) {
    return sourceParam === 'plan_mini_check' ? 'plan_mini_check' : 'plan'
  }
  return sourceParam === 'review' ? 'review' : 'manual'
}

function sessionIdFromPath(pathname: string) {
  const rest = pathname.replace(/^\/knowledge-check\/?/, '')
  if (!rest) return null
  const raw = rest.split('/')[0]
  if (!raw) return null
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

function pickerHref(planTaskId: string | null) {
  return planTaskId
    ? '/knowledge-check?' + new URLSearchParams({ source: 'plan', plan_task_id: planTaskId })
    : '/knowledge-check'
}

function ActionLink({
  to,
  variant = 'primary',
  children,
}: {
  to: string
  variant?: 'primary' | 'secondary'
  children: ReactNode
}) {
  return (
    <Link to={to} className={variant === 'primary' ? primaryLinkClass : secondaryLinkClass}>
      {children}
    </Link>
  )
}

function Badge({
  children,
  tone,
  icon,
}: {
  children: ReactNode
  tone: string
  icon?: 'clock' | 'knowledgeCheck' | 'fileText'
}) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-pill px-2 py-0.5 type-caption font-medium', tone)}>
      {icon ? <Icon name={icon} size={16} /> : null}
      {children}
    </span>
  )
}

const REASON_TONE: Record<string, string> = {
  plan: 'bg-teal-100 text-teal-500',
  review: 'bg-warning-100 text-warning',
  low_mastery: 'bg-coral-100 text-coral-700',
  unassessed: 'bg-slate-100 text-slate-700',
  ready: 'bg-bg-raised text-ink-2',
  source_missing: 'bg-warning-100 text-warning',
}

function MasteryCell({ value }: { value: number }) {
  const { t, locale } = useI18n()
  const level = masteryLevel(value)
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-x-1 font-medium', masteryTone(value))}>
      <span className="tabular">{formatPercent(locale, value)}</span>
      <span className="type-caption">({t('knowledge.masteryLevel.' + level)})</span>
    </span>
  )
}

export function PlanTaskCheckBanner({
  planTaskId,
  confirmed = false,
  notConfirmed = false,
}: {
  planTaskId?: string | null
  confirmed?: boolean
  notConfirmed?: boolean
}) {
  const { t } = useI18n()
  if (!confirmed && !notConfirmed && !planTaskId) return null
  const text = confirmed
    ? t('knowledge.planBanner.confirmed')
    : notConfirmed
      ? t('knowledge.planBanner.not_confirmed')
      : t('knowledge.planBanner.description')
  return (
    <section
      className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-teal-500 bg-teal-100 p-4"
      aria-label={t('knowledge.planBanner.title')}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span className="text-ink"><Icon name="knowledgeCheck" size={24} /></span>
        <div className="min-w-0 space-y-1">
          <h2 className="type-body font-medium text-ink">{t('knowledge.planBanner.title')}</h2>
          <p className="type-body-sm text-ink-2">{text}</p>
        </div>
      </div>
      <ActionLink to="/plan" variant="secondary">{t('knowledge.planBanner.open_plan')}</ActionLink>
    </section>
  )
}

export function SourceContext({ question }: { question: CheckQuestion }) {
  const { t } = useI18n()
  return (
    <section
      className="space-y-2 rounded-sm border border-border bg-bg-raised p-3"
      aria-label={t('knowledge.session.source_label')}
    >
      <p className="flex items-center gap-2 type-caption font-medium text-ink-2">
        <Icon name="quote" size={16} />
        {t('knowledge.session.source_label')}
      </p>
      <blockquote className="border-l-2 border-border pl-3 type-body-sm text-ink">
        <p>{question.source_quote}</p>
      </blockquote>
      <Link to="/storage" className="focus-ring inline-flex min-h-11 items-center rounded-sm type-body-sm font-medium text-teal-500 hover:underline">
        {t('knowledge.session.source_open')}
      </Link>
    </section>
  )
}

export function QuestionRenderer({
  question,
  value,
  onChange,
  disabled = false,
  error,
}: {
  question: CheckQuestion
  value: string | string[]
  onChange: (value: string | string[]) => void
  disabled?: boolean
  error?: string
}) {
  const { t } = useI18n()
  const baseId = useId().replace(/:/g, '')
  const choice = question.format === 'single_choice' || question.format === 'multiple_choice'
  const multiple = question.format === 'multiple_choice'
  const instructionId = baseId + '-instruction'
  const errorId = baseId + '-error'

  if (choice) {
    const options: QuestionOption[] = question.options
    const describedBy = error ? errorId : instructionId
    return (
      <fieldset className="space-y-3" disabled={disabled} aria-describedby={describedBy}>
        <legend className="type-body font-medium text-ink">{question.prompt}</legend>
        <p id={instructionId} className="type-caption text-ink-2">
          {multiple ? t('knowledge.question.choose_many') : t('knowledge.question.choose_one')}
        </p>
        <ul className="space-y-2">
          {options.map((option) => {
            const inputId = baseId + '-' + option.id
            const selected = multiple
              ? Array.isArray(value) && value.includes(option.id)
              : value === option.id
            return (
              <li key={option.id}>
                <label
                  htmlFor={inputId}
                  className={cn(
                    'flex min-h-11 cursor-pointer items-start gap-3 rounded-sm border p-3 type-body-sm text-ink',
                    selected
                      ? 'border-teal-500 bg-teal-100'
                      : 'border-border bg-surface hover:border-teal-500',
                    disabled ? 'cursor-not-allowed opacity-70' : '',
                  )}
                >
                  <input
                    id={inputId}
                    type={multiple ? 'checkbox' : 'radio'}
                    name={baseId + '-choice'}
                    value={option.id}
                    checked={selected}
                    disabled={disabled}
                    onChange={(event) => {
                      if (multiple) {
                        const checked = event.currentTarget.checked
                        const previous = Array.isArray(value) ? value : []
                        if (checked) {
                          onChange(previous.includes(option.id) ? previous : [...previous, option.id])
                        } else {
                          onChange(previous.filter((item) => item !== option.id))
                        }
                      } else {
                        onChange(option.id)
                      }
                    }}
                    className="mt-0.5 size-6 shrink-0 accent-teal-500 focus-ring"
                  />
                  <span className="min-w-0">{option.text}</span>
                </label>
              </li>
            )
          })}
        </ul>
        {error ? (
          <p id={errorId} role="alert" className="type-caption text-error">
            {error}
          </p>
        ) : null}
      </fieldset>
    )
  }

  if (question.format === 'short_answer') {
    const text = typeof value === 'string' ? value : ''
    return (
      <Input
        id={baseId + '-answer'}
        label={question.prompt}
        value={text}
        onChange={(event) => onChange(event.currentTarget.value)}
        disabled={disabled}
        maxLength={ANSWER_MAX}
        placeholder={t('knowledge.question.short_placeholder')}
        hint={t('knowledge.question.short_hint') + ' · ' + t('knowledge.question.chars', { count: text.length, max: ANSWER_MAX })}
        error={error}
        autoComplete="off"
      />
    )
  }

  const text = typeof value === 'string' ? value : ''
  const hintId = baseId + '-hint'
  const freeErrorId = baseId + '-error'
  return (
    <div className="space-y-2">
      <label htmlFor={baseId + '-explanation'} className="block type-body font-medium text-ink">
        {question.prompt}
      </label>
      <textarea
        id={baseId + '-explanation'}
        value={text}
        onChange={(event) => onChange(event.currentTarget.value)}
        disabled={disabled}
        maxLength={ANSWER_MAX}
        rows={5}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? hintId + ' ' + freeErrorId : hintId}
        placeholder={t('knowledge.question.explanation_placeholder')}
        className={cn(
          'focus-ring min-h-32 w-full rounded-sm border bg-surface p-3 type-body text-ink placeholder:text-ink-muted',
          error ? 'border-error' : 'border-border',
        )}
      />
      <p id={hintId} className="text-right type-caption tabular text-ink-2">
        {t('knowledge.question.chars', { count: text.length, max: ANSWER_MAX })}
      </p>
      {error ? (
        <p id={freeErrorId} role="alert" className="type-caption text-error">
          {error}
        </p>
      ) : null}
    </div>
  )
}

function formatAnswer(question: CheckQuestion, answer: string | string[] | undefined) {
  if (Array.isArray(answer)) {
    return answer
      .map((id) => question.options.find((option) => option.id === id)?.text ?? id)
      .join(', ')
  }
  if (typeof answer !== 'string') return ''
  if (question.format === 'single_choice' || question.format === 'multiple_choice') {
    return question.options.find((option) => option.id === answer)?.text ?? answer
  }
  return answer
}

function hasAnswerValue(answer: string | string[] | undefined) {
  if (Array.isArray(answer)) return answer.length > 0
  return typeof answer === 'string' && answer.trim() !== ''
}

export function AttemptFeedback({
  question,
  feedback,
  answer,
  index,
  showPrompt = false,
}: {
  question: CheckQuestion
  feedback?: StoredFeedback
  answer?: string | string[]
  index?: number
  showPrompt?: boolean
}) {
  const { t } = useI18n()
  const shownAnswer = answer ?? feedback?.answer
  const hasAnswer = hasAnswerValue(shownAnswer)
  const hasLists = Boolean(
    feedback && (
      feedback.covered_points.length
      || feedback.missed_points.length
      || feedback.misconceptions.length
    ),
  )
  const sectionLabel = showPrompt && index
    ? t('knowledge.result.question_title', { index })
    : t('knowledge.feedback.question_points')

  return (
    <section
      className="space-y-2 rounded-sm border border-border bg-surface p-3"
      aria-label={sectionLabel}
    >
      {showPrompt ? (
        <h3 className="type-body font-medium text-ink">
          {index ? t('knowledge.result.question_title', { index }) + '. ' : ''}{question.prompt}
        </h3>
      ) : null}
      {showPrompt && hasAnswer ? (
        <p className="type-body-sm text-ink-2">
          <span className="font-medium text-ink">{t('knowledge.feedback.your_answer')}:</span>{' '}
          {formatAnswer(question, shownAnswer)}
        </p>
      ) : null}
      {feedback ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn('type-caption font-medium', scoreTone(feedback.score))}>
              {t(scoreLabelKey(feedback.score))}
            </span>
            <span className="type-caption tabular text-ink-2">
              {t('knowledge.feedback.score', { value: percentNumber(feedback.score) })}
            </span>
          </div>
          {hasLists ? (
            <div className="grid gap-3 md:grid-cols-3">
              {feedback.covered_points.length ? (
                <div className="space-y-1">
                  <h4 className="type-caption font-medium text-ink">{t('knowledge.feedback.covered')}</h4>
                  <ul className="list-disc space-y-1 pl-5 type-body-sm text-ink-2">
                    {feedback.covered_points.map((point, pointIndex) => (
                      <li key={pointIndex}>{point}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {feedback.missed_points.length ? (
                <div className="space-y-1">
                  <h4 className="type-caption font-medium text-ink">{t('knowledge.feedback.missed')}</h4>
                  <ul className="list-disc space-y-1 pl-5 type-body-sm text-ink-2">
                    {feedback.missed_points.map((point, pointIndex) => (
                      <li key={pointIndex}>{point}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {feedback.misconceptions.length ? (
                <div className="space-y-1">
                  <h4 className="type-caption font-medium text-ink">{t('knowledge.feedback.misconceptions')}</h4>
                  <ul className="list-disc space-y-1 pl-5 type-body-sm text-ink-2">
                    {feedback.misconceptions.map((point, pointIndex) => (
                      <li key={pointIndex}>{point}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="type-caption text-ink-2">{t('knowledge.feedback.none')}</p>
          )}
        </>
      ) : (
        <p className="type-caption text-ink-2">{t('knowledge.feedback.no_data')}</p>
      )}
    </section>
  )
}

export function MasterySummary({
  updates,
  baseline,
  baselineKnown,
  topicNames,
}: {
  updates: MasteryUpdate[]
  baseline: Record<string, number | null>
  baselineKnown: boolean
  topicNames: Record<string, string>
}) {
  const { t, locale } = useI18n()
  const headingId = useId()
  return (
    <section className="space-y-3" aria-labelledby={headingId}>
      <h2 id={headingId} className="type-title text-ink">{t('knowledge.result.mastery_title')}</h2>
      <div className="overflow-x-auto rounded-sm border border-border">
        <table className="min-w-max w-full border-collapse type-body-sm">
          <caption className="sr-only">{t('knowledge.result.mastery_title')}</caption>
          <thead>
            <tr className="border-b border-border bg-bg-raised text-left type-caption text-ink-2">
              <th scope="col" className="px-3 py-2 font-medium">{t('knowledge.result.mastery_topic')}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t('knowledge.result.mastery_before')}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t('knowledge.result.mastery_after')}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t('knowledge.result.mastery_status')}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t('knowledge.result.mastery_checks')}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t('knowledge.result.mastery_next')}</th>
            </tr>
          </thead>
          <tbody>
            {updates.map((update) => {
              const name = topicNames[update.topic_id]
                ?? t('knowledge.session.unknown_topic', { id: update.topic_id.slice(0, 8) })
              const inBaseline = Object.prototype.hasOwnProperty.call(baseline, update.topic_id)
              const before = baselineKnown ? (inBaseline ? baseline[update.topic_id] : null) : undefined
              return (
                <tr key={update.topic_id} className="border-b border-border align-top last:border-b-0">
                  <th scope="row" className="px-3 py-2 font-medium text-ink">{name}</th>
                  <td className="px-3 py-2 text-ink-2">
                    {before === undefined ? (
                      t('knowledge.result.mastery_unknown')
                    ) : before === null ? (
                      t('knowledge.result.mastery_unassessed')
                    ) : (
                      <MasteryCell value={before} />
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {update.mastery === null ? (
                      <span className="text-ink-2">{t('knowledge.result.mastery_unassessed')}</span>
                    ) : (
                      <MasteryCell value={update.mastery} />
                    )}
                  </td>
                  <td className="px-3 py-2 text-ink-2">
                    {update.mastered
                      ? t('knowledge.result.mastery_mastered')
                      : t('knowledge.result.mastery_learning')}
                  </td>
                  <td className="px-3 py-2 tabular text-ink-2">{update.qualified_checks}</td>
                  <td className="px-3 py-2 text-ink-2">
                    {formatDateTime(locale, update.next_review_at) || '—'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function TopicReviewPicker({
  topics,
  selected,
  planTopicId,
  isPlan,
  starting,
  maxNotice,
  startError,
  attempts,
  onToggle,
  onStart,
  onRetry,
}: {
  topics: TopicSummary[]
  selected: string[]
  planTopicId: string | null
  isPlan: boolean
  starting: boolean
  maxNotice: string
  startError: { key: string; retryAfter?: number | null } | null
  attempts: AttemptSummary[]
  onToggle: (topicId: string) => void
  onStart: () => void
  onRetry: () => void
}) {
  const { t, locale } = useI18n()
  const [now] = useState(() => Date.now())
  const selectedTopics = topics.filter((topic) => selected.includes(topic.topic_id))
  const unavailableSelected = selectedTopics.filter((topic) => !topic.source_available)
  const canStart = !starting
    && !unavailableSelected.length
    && (selected.length > 0 || isPlan)
  const ordered = [...topics].sort((first, second) => {
    const priority = (topic: TopicSummary) => {
      if (planTopicId && topic.topic_id === planTopicId) return 0
      if (!topic.source_available) return 4
      const due = Boolean(topic.next_review_at && Date.parse(topic.next_review_at) <= now)
      if (due) return 1
      if (topic.mastery === null || topic.mastery < LOW_MASTERY) return 2
      return 3
    }
    return priority(first) - priority(second)
  })
  const selectedOne = selectedTopics.length === 1 ? selectedTopics[0] : null

  return (
    <>
      <Card className="study-panel space-y-4 border border-border">
        <div className="space-y-1">
          <h2 className="type-title text-ink">{t('knowledge.picker.title')}</h2>
          <p className="type-body-sm text-ink-2">{t('knowledge.picker.description')}</p>
        </div>
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" aria-label={t('knowledge.picker.topics_label')}>
          {ordered.map((topic) => {
            const isSelected = selected.includes(topic.topic_id)
            const due = Boolean(topic.next_review_at && Date.parse(topic.next_review_at) <= now)
            const reasons: string[] = []
            if (planTopicId && topic.topic_id === planTopicId) reasons.push('plan')
            if (due) reasons.push('review')
            if (topic.mastery === null) reasons.push('unassessed')
            else if (topic.mastery < LOW_MASTERY) reasons.push('low_mastery')
            else if (!due) reasons.push('ready')
            const checkboxId = 'knowledge-topic-' + topic.topic_id
            return (
              <li key={topic.topic_id} className="min-w-0">
                <label
                  htmlFor={checkboxId}
                  className={cn(
                    'flex h-full cursor-pointer flex-col gap-3 rounded-md border p-3',
                    isSelected ? 'border-teal-500 bg-teal-100' : 'border-border bg-surface hover:border-teal-500',
                    starting ? 'cursor-not-allowed opacity-70' : '',
                  )}
                >
                  <span className="flex items-start gap-3">
                    <input
                      id={checkboxId}
                      type="checkbox"
                      checked={isSelected}
                      disabled={starting}
                      onChange={() => onToggle(topic.topic_id)}
                      className="mt-0.5 size-6 shrink-0 accent-teal-500 focus-ring"
                    />
                    <span className="min-w-0 space-y-1">
                      <span className="block type-body font-medium text-ink">{topic.name}</span>
                      {topic.mastery === null ? (
                        <span className="block type-caption text-ink-2">{t('knowledge.topic.unassessed')}</span>
                      ) : (
                        <span className={cn('block type-caption font-medium', masteryTone(topic.mastery))}>
                          {t('knowledge.topic.mastery', { value: percentNumber(topic.mastery) })}
                          {' · '}
                          {t('knowledge.masteryLevel.' + masteryLevel(topic.mastery))}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    {reasons.map((reason) => (
                      <Badge key={reason} tone={REASON_TONE[reason] ?? 'bg-bg-raised text-ink-2'} icon={reason === 'plan' ? 'knowledgeCheck' : reason === 'review' ? 'clock' : undefined}>
                        {t('knowledge.reason.' + reason)}
                      </Badge>
                    ))}
                    {!topic.source_available ? (
                      <Badge tone={REASON_TONE.source_missing} icon="fileText">
                        {t('knowledge.reason.source_missing')}
                      </Badge>
                    ) : null}
                  </span>
                  {topic.next_review_at ? (
                    <span className="block type-caption text-ink-2">
                      {t('knowledge.topic.next_review', { date: formatDateTime(locale, topic.next_review_at) || '—' })}
                    </span>
                  ) : null}
                  {!topic.source_available ? (
                    <span className="block type-caption text-warning">{t('knowledge.topic.source_missing')}</span>
                  ) : null}
                </label>
              </li>
            )
          })}
        </ul>
      </Card>

      <Card className="study-panel space-y-3 border border-border">
        <div className="space-y-1">
          <p role="status" className="type-body-sm font-medium text-ink">
            {selectedOne
              ? t('knowledge.picker.selected_one', { name: selectedOne.name })
              : t('knowledge.picker.selected_many', { count: selected.length })}
          </p>
          {maxNotice ? <p role="alert" className="type-caption text-error">{maxNotice}</p> : null}
          {unavailableSelected.length ? (
            <p role="alert" className="type-caption text-warning">{t('knowledge.source_required')}</p>
          ) : null}
          {isPlan && !selected.length ? (
            <p className="type-caption text-ink-2">{t('knowledge.picker.auto_topic')}</p>
          ) : null}
          {startError ? (
            <div role="alert" className="space-y-1 rounded-sm border border-error bg-error-100 p-3 type-body-sm text-error">
              <p>{t(startError.key)}</p>
              {startError.retryAfter ? (
                <p className="type-caption">{t('knowledge.limit_retry', { seconds: startError.retryAfter })}</p>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button loading={starting} disabled={!canStart} onClick={onStart}>
            {starting ? t('knowledge.picker.starting') : t('knowledge.picker.start')}
          </Button>
        </div>
      </Card>

      <Card className="study-panel space-y-3 border border-border">
        <h2 className="type-title text-ink">{t('knowledge.picker.history_title')}</h2>
        {attempts.length ? (
          <ul className="space-y-2">
            {attempts.slice(0, 5).map((attempt) => (
              <li
                key={attempt.attempt_id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border bg-surface p-3 type-body-sm"
              >
                <span className="font-medium text-ink">
                  {t('knowledge.picker.history_score', { value: percentNumber(attempt.score) })}
                </span>
                <span className="type-caption text-ink-2">
                  {t('knowledge.picker.history_topics', { count: attempt.topic_ids.length })}
                </span>
                <span className="type-caption tabular text-ink-2">
                  {t('knowledge.picker.history_date', { date: formatDateTime(locale, attempt.created_at) || '—' })}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="type-body-sm text-ink-2">{t('knowledge.picker.history_empty')}</p>
        )}
        <Button variant="ghost" size="sm" onClick={onRetry}>{t('knowledge.retry')}</Button>
      </Card>
    </>
  )
}

function PickerPage({
  topicParam,
  planTaskId,
  sourceParam,
}: {
  topicParam: string | null
  planTaskId: string | null
  sourceParam: string | null
}) {
  const { t } = useI18n()
  const { navigate } = useRouter()
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'limit'>('loading')
  const [topics, setTopics] = useState<TopicSummary[]>([])
  const [attempts, setAttempts] = useState<AttemptSummary[]>([])
  const [loadInfo, setLoadInfo] = useState<{ key: string; retryAfter?: number | null } | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [selected, setSelected] = useState<string[]>(() => (topicParam ? [topicParam] : []))
  const [maxNotice, setMaxNotice] = useState('')
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState<{ key: string; retryAfter?: number | null } | null>(null)
  const source = resolveSource(planTaskId, sourceParam)
  const isPlan = source === 'plan' || source === 'plan_mini_check'

  useEffect(() => {
    setSelected(topicParam ? [topicParam] : [])
  }, [topicParam])

  useEffect(() => {
    const controller = new AbortController()
    setState('loading')
    setLoadInfo(null)
    const load = async () => {
      try {
        const [loadedTopics, loadedAttempts] = await Promise.all([
          loadTopics(controller.signal),
          loadAttempts(controller.signal).catch(() => null),
        ])
        if (controller.signal.aborted) return
        setTopics(loadedTopics)
        setAttempts(loadedAttempts?.attempts ?? [])
        setSelected((current) => current.filter((id) => loadedTopics.some((topic) => topic.topic_id === id)))
        setState('ready')
      } catch (error) {
        if (controller.signal.aborted) return
        const info = knowledgeError(error)
        setLoadInfo({ key: info.key, retryAfter: info.retryAfter })
        setState(info.limit ? 'limit' : 'error')
      }
    }
    void load()
    return () => controller.abort()
  }, [reloadKey])

  const retry = () => setReloadKey((value) => value + 1)

  const toggle = (topicId: string) => {
    setMaxNotice('')
    setStartError(null)
    if (selected.includes(topicId)) {
      setSelected(selected.filter((id) => id !== topicId))
      return
    }
    if (selected.length >= MAX_TOPICS) {
      setMaxNotice(t('knowledge.picker.max_limit'))
      return
    }
    setSelected([...selected, topicId])
  }

  const start = async () => {
    if (starting) return
    setStartError(null)
    if (!selected.length && !isPlan) return
    setStarting(true)
    try {
      const created = await createSession({
        topic_ids: selected,
        source,
        ...(isPlan && planTaskId ? { plan_task_id: planTaskId } : {}),
      })
      const query = isPlan && planTaskId
        ? '?' + new URLSearchParams({ plan_task_id: planTaskId })
        : ''
      navigate('/knowledge-check/' + encodeURIComponent(created.session_id) + query)
    } catch (error) {
      const info = knowledgeError(error)
      setStartError({ key: info.key, retryAfter: info.retryAfter })
    } finally {
      setStarting(false)
    }
  }

  return (
    <div className="study-page space-y-5">
      <header className="study-heading">
        <h1>{t('knowledge.title')}</h1>
        <p className="type-body-sm text-ink-2">{t('knowledge.subtitle')}</p>
      </header>
      {isPlan ? <PlanTaskCheckBanner planTaskId={planTaskId} /> : null}

      {state === 'loading' ? (
        <Card className="study-panel space-y-4 border border-border" aria-busy="true">
          <Skeleton label={t('knowledge.loading')} className="h-7 w-2/3" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </Card>
      ) : null}

      {state === 'error' ? (
        <Card className="study-panel border border-border">
          <EmptyState
            title={t('knowledge.load_error_title')}
            description={loadInfo ? t(loadInfo.key) : t('knowledge.load_error_description')}
            action={<Button onClick={retry}>{t('knowledge.retry')}</Button>}
            titleLevel="h2"
          />
        </Card>
      ) : null}

      {state === 'limit' ? (
        <Card className="study-panel border border-border">
          <EmptyState
            title={t('knowledge.limit_title')}
            description={t(loadInfo?.key ?? 'common.error.rate_limited')}
            action={(
              <div className="space-y-2 text-center">
                {loadInfo?.retryAfter ? (
                  <p className="type-caption text-ink-2">
                    {t('knowledge.limit_retry', { seconds: loadInfo.retryAfter })}
                  </p>
                ) : null}
                <Button onClick={retry}>{t('knowledge.retry')}</Button>
              </div>
            )}
            titleLevel="h2"
          />
        </Card>
      ) : null}

      {state === 'ready' && !topics.length ? (
        <Card className="study-panel study-empty border border-border">
          <EmptyState
            illustration={<Icon name="knowledgeCheck" size={28} />}
            title={t('knowledge.picker.empty_title')}
            description={t('knowledge.picker.empty_description')}
            action={<ActionLink to="/storage">{t('knowledge.picker.empty_action')}</ActionLink>}
            titleLevel="h2"
          />
        </Card>
      ) : null}

      {state === 'ready' && topics.length ? (
        <TopicReviewPicker
          topics={topics}
          selected={selected}
          planTopicId={topicParam}
          isPlan={isPlan}
          starting={starting}
          maxNotice={maxNotice}
          startError={startError}
          attempts={attempts}
          onToggle={toggle}
          onStart={() => void start()}
          onRetry={retry}
        />
      ) : null}
    </div>
  )
}

function buildAnswerPayload(question: CheckQuestion, value: string | string[]) {
  if (question.format === 'multiple_choice') {
    return Array.isArray(value) ? value : []
  }
  if (question.format === 'single_choice') {
    return typeof value === 'string' ? value : ''
  }
  return typeof value === 'string' ? value : ''
}

function ResultView({
  result,
  questions,
  feedback,
  detail,
  detailLoading,
  detailError,
  baseline,
  baselineKnown,
  topicNames,
  planTaskId,
  onRetryDetail,
}: {
  result: CompleteResult
  questions: CheckQuestion[]
  feedback: Record<string, StoredFeedback>
  detail: AttemptDetail | null
  detailLoading: boolean
  detailError: boolean
  baseline: Record<string, number | null>
  baselineKnown: boolean
  topicNames: Record<string, string>
  planTaskId: string | null
  onRetryDetail: () => void
}) {
  const { t, locale } = useI18n()
  const detailAnswers = new Map((detail?.answers ?? []).map((item) => [item.question_id, item]))
  const nextReview = formatDateTime(locale, result.next_review_at) || '—'
  return (
    <div className="study-page space-y-5">
      <header className="study-heading">
        <h1>{t('knowledge.result.title')}</h1>
      </header>
      {result.confirmed_plan_task_id ? (
        <PlanTaskCheckBanner confirmed />
      ) : planTaskId ? (
        <PlanTaskCheckBanner planTaskId={planTaskId} notConfirmed />
      ) : null}

      <Card className="study-panel space-y-3 border border-border">
        <div role="status" aria-live="polite" className="space-y-2">
          <p className="type-title text-ink">
            {t('knowledge.result.score', { value: percentNumber(result.score) })}
          </p>
          <p className={cn('type-body-sm font-medium', result.mastered ? 'text-success' : 'text-ink-2')}>
            {result.mastered ? t('knowledge.result.mastered') : t('knowledge.result.not_mastered')}
          </p>
          <p className="type-body-sm text-ink-2">
            {t('knowledge.result.next_review', { date: nextReview })}
          </p>
        </div>
      </Card>

      <MasterySummary
        updates={result.mastery_updates ?? []}
        baseline={baseline}
        baselineKnown={baselineKnown}
        topicNames={topicNames}
      />

      <section className="space-y-3" aria-label={t('knowledge.result.feedback_title')}>
        <h2 className="type-title text-ink">{t('knowledge.result.feedback_title')}</h2>
        {detailLoading ? (
          <p role="status" className="type-body-sm text-ink-2">{t('knowledge.result.loading_detail')}</p>
        ) : null}
        {detailError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-error bg-error-100 p-3 type-body-sm text-error">
            <p>{t('knowledge.result.detail_error')}</p>
            <Button variant="ghost" size="sm" onClick={onRetryDetail}>
              {t('knowledge.result.retry_detail')}
            </Button>
          </div>
        ) : null}
        <div className="space-y-3">
          {questions.map((question, index) => {
            const fromDetail = detailAnswers.get(question.question_id)
            const stored = feedback[question.question_id]
            const combined: StoredFeedback | undefined = fromDetail
              ? {
                  question_id: question.question_id,
                  score: fromDetail.score,
                  covered_points: fromDetail.covered_points ?? [],
                  missed_points: fromDetail.missed_points ?? [],
                  misconceptions: fromDetail.misconceptions ?? [],
                  answer: fromDetail.answer,
                }
              : stored
            return (
              <AttemptFeedback
                key={question.question_id}
                question={question}
                feedback={combined}
                answer={combined?.answer}
                index={index + 1}
                showPrompt
              />
            )
          })}
        </div>
      </section>

      <Card className="study-panel space-y-3 border border-border">
        <h2 className="type-title text-ink">{t('knowledge.result.evidence_title')}</h2>
        <dl className="space-y-2 type-body-sm">
          <div className="flex flex-wrap gap-x-2">
            <dt className="font-medium text-ink">{t('knowledge.result.evidence_attempt')}:</dt>
            <dd className="break-all type-mono text-ink-2">{result.attempt_id}</dd>
          </div>
          {detail?.created_at ? (
            <div className="flex flex-wrap gap-x-2">
              <dt className="font-medium text-ink">{t('knowledge.result.evidence_created')}:</dt>
              <dd className="text-ink-2">{formatDateTime(locale, detail.created_at)}</dd>
            </div>
          ) : null}
          {result.confirmed_plan_task_id ? (
            <div>
              <dt className="break-all font-medium text-ink">
                {t('knowledge.result.evidence_confirmed', { id: result.confirmed_plan_task_id })}
              </dt>
            </div>
          ) : null}
        </dl>
      </Card>

      <div className="flex flex-wrap gap-2">
        <ActionLink to="/knowledge-check">{t('knowledge.result.new_check')}</ActionLink>
        {result.confirmed_plan_task_id || planTaskId ? (
          <ActionLink to="/plan" variant="secondary">{t('knowledge.result.open_plan')}</ActionLink>
        ) : null}
      </div>
    </div>
  )
}

function SessionPage({
  sessionId,
  planTaskId,
}: {
  sessionId: string
  planTaskId: string | null
}) {
  const { t, locale } = useI18n()
  const [state, setState] = useState<'loading' | 'ready' | 'generating' | 'unavailable' | 'error' | 'limit'>('loading')
  const [reloadKey, setReloadKey] = useState(0)
  const [session, setSession] = useState<CheckSession | null>(null)
  const [etag, setEtag] = useState('')
  const [baseline, setBaseline] = useState<Record<string, number | null>>({})
  const [baselineKnown, setBaselineKnown] = useState(false)
  const [topicNames, setTopicNames] = useState<Record<string, string>>({})
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({})
  const [feedback, setFeedback] = useState<Record<string, StoredFeedback>>({})
  const [currentIndex, setCurrentIndex] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [finishing, setFinishing] = useState(false)
  const [submitError, setSubmitError] = useState<(KnowledgeErrorInfo & { questionId: string }) | null>(null)
  const [completeError, setCompleteError] = useState<KnowledgeErrorInfo | null>(null)
  const [unavailableKey, setUnavailableKey] = useState('knowledge.session_unavailable')
  const [errorInfo, setErrorInfo] = useState<KnowledgeErrorInfo | null>(null)
  const [expired, setExpired] = useState(false)
  const [result, setResult] = useState<CompleteResult | null>(null)
  const [detail, setDetail] = useState<AttemptDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState(false)

  const loadDetail = async (attemptId: string) => {
    setDetailLoading(true)
    setDetailError(false)
    try {
      const loaded = await loadAttemptDetail(attemptId)
      setDetail(loaded)
    } catch {
      setDetailError(true)
    } finally {
      setDetailLoading(false)
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    setState('loading')
    setResult(null)
    setDetail(null)
    setDetailError(false)
    setDetailLoading(false)
    setSubmitError(null)
    setCompleteError(null)
    setErrorInfo(null)
    setExpired(false)
    const load = async () => {
      try {
        const [loaded, mastery, loadedTopics] = await Promise.all([
          loadSession(sessionId, controller.signal),
          loadMastery(controller.signal).catch(() => null),
          loadTopics(controller.signal).catch(() => null),
        ])
        if (controller.signal.aborted) return
        setTopicNames(Object.fromEntries((loadedTopics ?? []).map((topic) => [topic.topic_id, topic.name])))
        if (mastery && loaded.status !== 'completed') {
          setBaseline(Object.fromEntries(mastery.topics.map((topic) => [topic.topic_id, topic.mastery])))
          setBaselineKnown(true)
        } else {
          setBaselineKnown(false)
        }
        setSession(loaded)
        setEtag(loaded.etag)
        if (loaded.status === 'completed') {
          const completed = await completeSession(loaded.session_id, loaded.etag)
          if (controller.signal.aborted) return
          setResult(completed)
          setState('ready')
          void loadDetail(completed.attempt_id)
          return
        }
        if (loaded.status === 'generating' || loaded.status === 'queued') {
          setState('generating')
          return
        }
        if (loaded.status === 'unavailable' || !loaded.questions.length) {
          setUnavailableKey('knowledge.session_unavailable')
          setState('unavailable')
          return
        }
        setState('ready')
      } catch (error) {
        if (controller.signal.aborted) return
        const info = knowledgeError(error)
        if (info.sessionUnavailable) {
          setUnavailableKey(info.key)
          setState('unavailable')
        } else if (info.limit) {
          setErrorInfo(info)
          setState('limit')
        } else {
          setErrorInfo(info)
          setState('error')
        }
      }
    }
    void load()
    return () => controller.abort()
  }, [sessionId, reloadKey])

  useEffect(() => {
    const expires = session?.expires_at
    if (!expires || session?.status === 'completed') {
      setExpired(false)
      return
    }
    const check = () => {
      const timestamp = Date.parse(expires)
      setExpired(Number.isFinite(timestamp) && timestamp <= Date.now())
    }
    check()
    const timer = setInterval(check, 1000)
    return () => clearInterval(timer)
  }, [session?.expires_at, session?.status])

  const reload = () => {
    setReloadKey((value) => value + 1)
  }

  const questions = session?.questions ?? []
  const question = questions[currentIndex]
  const answeredCount = questions.filter((item) => Boolean(feedback[item.question_id])).length
  const allSaved = questions.length > 0 && questions.every((item) => Boolean(feedback[item.question_id]))

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!session || !question || submitting || expired) return
    if (feedback[question.question_id]) return
    const value = answers[question.question_id] ?? (question.format === 'multiple_choice' ? [] : '')
    const payload = buildAnswerPayload(question, value)
    const empty = Array.isArray(payload) ? !payload.length : !payload.trim()
    if (empty) {
      setSubmitError({
        questionId: question.question_id,
        key: 'knowledge.question.required',
        sessionUnavailable: false,
        limit: false,
        conflict: false,
        evalUnavailable: false,
        retryAfter: null,
      })
      return
    }
    setSubmitting(true)
    setSubmitError(null)
    try {
      const response = await submitAnswer(session, etag, question.question_id, payload)
      setEtag(response.etag)
      const scored = response.answers.find((item) => item.question_id === question.question_id)
        ?? response.answers[0]
      if (scored) {
        setFeedback((current) => ({
          ...current,
          [question.question_id]: { ...scored, answer: payload },
        }))
      }
    } catch (error) {
      const info = knowledgeError(error)
      if (info.sessionUnavailable) {
        setUnavailableKey(info.key)
        setState('unavailable')
        return
      }
      setSubmitError({ ...info, questionId: question.question_id })
    } finally {
      setSubmitting(false)
    }
  }

  const finish = async () => {
    if (!session || finishing || !allSaved || expired) return
    setFinishing(true)
    setCompleteError(null)
    try {
      const completed = await completeSession(session.session_id, etag)
      setResult(completed)
      setState('ready')
      void loadDetail(completed.attempt_id)
    } catch (error) {
      const info = knowledgeError(error)
      if (info.sessionUnavailable) {
        setUnavailableKey(info.key)
        setState('unavailable')
        return
      }
      setCompleteError(info)
    } finally {
      setFinishing(false)
    }
  }

  const backHref = pickerHref(planTaskId)

  if (result) {
    return (
      <ResultView
        result={result}
        questions={questions}
        feedback={feedback}
        detail={detail}
        detailLoading={detailLoading}
        detailError={detailError}
        baseline={baseline}
        baselineKnown={baselineKnown}
        topicNames={topicNames}
        planTaskId={planTaskId}
        onRetryDetail={() => void loadDetail(result.attempt_id)}
      />
    )
  }

  const currentTopicName = question
    ? topicNames[question.topic_id] ?? t('knowledge.session.unknown_topic', { id: question.topic_id.slice(0, 8) })
    : ''
  const savedFeedback = question ? feedback[question.question_id] : undefined
  const submitFieldError = question && submitError?.questionId === question.question_id
    && !submitError.conflict && !submitError.limit && !submitError.evalUnavailable
    ? t(submitError.key)
    : undefined
  const submitInlineAlert = question && submitError?.questionId === question.question_id
    && (submitError.conflict || submitError.limit || submitError.evalUnavailable)
    ? submitError
    : null

  return (
    <div
      className="study-page space-y-5"
      aria-busy={state === 'loading' || submitting || finishing || undefined}
    >
      <header className="study-heading flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <h1>{state === 'ready' && session ? t('knowledge.session.title') : t('knowledge.title')}</h1>
          {state === 'ready' && session ? (
            <p className="type-body-sm text-ink-2">
              {t('knowledge.session.progress', { answered: answeredCount, total: questions.length })}
            </p>
          ) : null}
        </div>
        <Link to={backHref} className={backLinkClass}>{t('knowledge.session.back')}</Link>
      </header>

      {planTaskId ? <PlanTaskCheckBanner planTaskId={planTaskId} /> : null}

      {state === 'loading' ? (
        <Card className="study-panel space-y-4 border border-border" aria-busy="true">
          <Skeleton label={t('knowledge.session.loading')} className="h-7 w-1/2" />
          <Skeleton className="h-28" />
          <Skeleton className="h-16" />
        </Card>
      ) : null}

      {state === 'generating' ? (
        <Card className="study-panel space-y-3 border border-border">
          <p role="status" className="type-body-sm text-ink-2">{t('knowledge.session.generating')}</p>
          <Button variant="secondary" onClick={reload}>{t('knowledge.session.refresh')}</Button>
        </Card>
      ) : null}

      {state === 'unavailable' ? (
        <Card className="study-panel border border-border">
          <EmptyState
            title={t('knowledge.session.unavailable_title')}
            description={t(unavailableKey)}
            action={<ActionLink to={backHref}>{t('knowledge.session.new_check')}</ActionLink>}
            titleLevel="h2"
          />
        </Card>
      ) : null}

      {state === 'error' ? (
        <Card className="study-panel border border-border">
          <EmptyState
            title={t('knowledge.session.error_title')}
            description={errorInfo?.key ? t(errorInfo.key) : t('knowledge.session.error_description')}
            action={<Button onClick={reload}>{t('knowledge.session.reload')}</Button>}
            titleLevel="h2"
          />
        </Card>
      ) : null}

      {state === 'limit' ? (
        <Card className="study-panel border border-border">
          <EmptyState
            title={t('knowledge.session.limit_title')}
            description={errorInfo?.key ? t(errorInfo.key) : t('knowledge.session.error_description')}
            action={(
              <div className="space-y-2 text-center">
                {errorInfo?.retryAfter ? (
                  <p className="type-caption text-ink-2">
                    {t('knowledge.limit_retry', { seconds: errorInfo.retryAfter })}
                  </p>
                ) : null}
                <Button onClick={reload}>{t('knowledge.session.reload')}</Button>
              </div>
            )}
            titleLevel="h2"
          />
        </Card>
      ) : null}

      {state === 'ready' && session && !questions.length ? (
        <Card className="study-panel border border-border">
          <EmptyState
            title={t('knowledge.session.unavailable_title')}
            description={t('knowledge.session_unavailable')}
            action={<ActionLink to={backHref}>{t('knowledge.session.new_check')}</ActionLink>}
            titleLevel="h2"
          />
        </Card>
      ) : null}

      {state === 'ready' && session && question ? (
        <>
          {expired ? (
            <section
              role="alert"
              className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-warning bg-warning-100 p-4"
            >
              <div className="space-y-1">
                <h2 className="type-body font-medium text-ink">{t('knowledge.session.expired_title')}</h2>
                <p className="type-body-sm text-ink-2">{t('knowledge.session.expired_description')}</p>
              </div>
              <ActionLink to={backHref}>{t('knowledge.session.new_check')}</ActionLink>
            </section>
          ) : null}

          <Card className="study-panel space-y-4 border border-border">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-pill bg-bg-raised px-2 py-0.5 type-caption font-medium text-ink-2">
                  {t(formatLabelKey(question.format))}
                </span>
                <span className="type-caption text-ink-2">{currentTopicName}</span>
              </div>
              <span className="type-caption tabular text-ink-2">
                {t('knowledge.session.question_of', { index: currentIndex + 1, total: questions.length })}
              </span>
            </div>
            <ProgressBar
              value={answeredCount}
              max={questions.length}
              label={t('knowledge.session.progress_label')}
            />
            {session.expires_at ? (
              <p className="type-caption text-ink-2">
                {t('knowledge.session.time_left', {
                  date: formatDateTime(locale, session.expires_at) || '—',
                })}
              </p>
            ) : null}
            <SourceContext question={question} />
            <form onSubmit={(event) => void submit(event)} className="space-y-4" noValidate>
              <QuestionRenderer
                question={question}
                value={answers[question.question_id] ?? (question.format === 'multiple_choice' ? [] : '')}
                onChange={(value) => {
                  setAnswers((current) => ({ ...current, [question.question_id]: value }))
                  if (submitError?.questionId === question.question_id) setSubmitError(null)
                }}
                disabled={expired || Boolean(savedFeedback) || submitting}
                error={submitFieldError}
              />
              {submitInlineAlert ? (
                <div
                  role="alert"
                  className="space-y-2 rounded-sm border border-border bg-bg-raised p-3 type-body-sm text-ink"
                >
                  <p>{t(submitInlineAlert.key)}</p>
                  {submitInlineAlert.evalUnavailable ? (
                    <p className="type-caption text-ink-2">{t('knowledge.session.eval_unavailable_hint')}</p>
                  ) : null}
                  {submitInlineAlert.limit && submitInlineAlert.retryAfter ? (
                    <p className="type-caption text-ink-2">
                      {t('knowledge.limit_retry', { seconds: submitInlineAlert.retryAfter })}
                    </p>
                  ) : null}
                  {submitInlineAlert.conflict ? (
                    <Button variant="ghost" size="sm" onClick={reload}>
                      {t('knowledge.session.reload')}
                    </Button>
                  ) : null}
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-3">
                {!savedFeedback ? (
                  <Button type="submit" loading={submitting} disabled={expired || submitting}>
                    {submitting ? t('knowledge.session.submitting') : t('knowledge.session.submit')}
                  </Button>
                ) : (
                  <p role="status" className="inline-flex items-center gap-1 type-body-sm text-success">
                    <Icon name="check" size={16} />
                    {t('knowledge.session.saved')}
                  </p>
                )}
              </div>
            </form>
            {savedFeedback ? (
              <AttemptFeedback
                question={question}
                feedback={savedFeedback}
                answer={savedFeedback.answer}
              />
            ) : null}
          </Card>

          <Card className="study-panel space-y-3 border border-border">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                variant="ghost"
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((index) => Math.max(0, index - 1))}
              >
                {t('knowledge.session.previous')}
              </Button>
              <span className="type-caption tabular text-ink-2">
                {t('knowledge.session.question_of', { index: currentIndex + 1, total: questions.length })}
              </span>
              <Button
                variant="ghost"
                disabled={currentIndex >= questions.length - 1}
                onClick={() => setCurrentIndex((index) => Math.min(questions.length - 1, index + 1))}
              >
                {t('knowledge.session.next')}
              </Button>
            </div>
            <div className="space-y-3 border-t border-border pt-3">
              <p role="status" className="type-body-sm text-ink-2">
                {allSaved ? t('knowledge.session.all_answered') : t('knowledge.session.finish_hint')}
              </p>
              {completeError ? (
                <div role="alert" className="space-y-2 rounded-sm border border-error bg-error-100 p-3 type-body-sm text-error">
                  <p>{t(completeError.key)}</p>
                  {completeError.retryAfter ? (
                    <p className="type-caption">{t('knowledge.limit_retry', { seconds: completeError.retryAfter })}</p>
                  ) : null}
                  {completeError.conflict ? (
                    <Button variant="ghost" size="sm" onClick={reload}>
                      {t('knowledge.session.reload')}
                    </Button>
                  ) : null}
                </div>
              ) : null}
              <div className="flex flex-wrap justify-end">
                <Button
                  loading={finishing}
                  disabled={!allSaved || expired || finishing}
                  onClick={() => void finish()}
                >
                  {finishing ? t('knowledge.session.finishing') : t('knowledge.session.finish')}
                </Button>
              </div>
            </div>
          </Card>
        </>
      ) : null}
    </div>
  )
}

export function KnowledgeCheckPage() {
  const { location } = useRouter()
  const params = new URLSearchParams(location.search)
  const sessionId = sessionIdFromPath(location.pathname)
  const planTaskId = params.get('plan_task_id')
  if (sessionId) {
    return <SessionPage key={sessionId} sessionId={sessionId} planTaskId={planTaskId} />
  }
  return (
    <PickerPage
      topicParam={params.get('topic')}
      planTaskId={planTaskId}
      sourceParam={params.get('source')}
    />
  )
}
