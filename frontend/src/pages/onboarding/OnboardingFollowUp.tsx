import { useState } from 'react'
import { Button } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import type { ClarificationQuestion, GoalOption } from '../../onboarding/types'

export function GoalDialogue({ options, busy, onChoose, onEdit, onSkip }: {
  options: GoalOption[]
  busy: boolean
  onChoose: (goal: string) => void
  onEdit: () => void
  onSkip: () => void
}) {
  const { t } = useI18n()
  return <section className="public-followup space-y-4" aria-labelledby="goal-dialogue">
    <h2 id="goal-dialogue" className="type-h2 text-ink">{t('onboarding.followUp.goals')}</h2>
    <ul className="space-y-2">
      {options.map((option) => <li key={option.id}>
        <Button className="public-wizard-choice h-auto w-full justify-start whitespace-normal break-words py-3 text-left" variant="secondary" disabled={busy} onClick={() => onChoose(option.text)}>
          {option.text}
        </Button>
      </li>)}
    </ul>
    <div className="flex flex-wrap gap-2">
      <Button variant="ghost" disabled={busy} onClick={onEdit}>{t('onboarding.followUp.ownGoal')}</Button>
      <Button variant="ghost" disabled={busy} onClick={onSkip}>{t('onboarding.followUp.skipGoal')}</Button>
    </div>
  </section>
}

export function ClarificationDialogue({ question, busy, onAnswer }: {
  question: ClarificationQuestion
  busy: boolean
  onAnswer: (answer: string | null) => void
}) {
  const { t } = useI18n()
  const [answer, setAnswer] = useState('')
  return <form className="public-followup space-y-4" onSubmit={(event) => {
    event.preventDefault()
    if (!busy && answer.trim()) onAnswer(answer.trim())
  }}>
    <h2 className="type-h2 text-ink">{t('onboarding.followUp.question')}</h2>
    <label className="block space-y-3">
      <span className="block type-body text-ink">{question.text}</span>
      <textarea className="focus-ring min-h-24 w-full rounded-sm border border-border bg-bg-raised p-3 type-body text-ink"
        value={answer} disabled={busy} maxLength={300} onChange={(event) => setAnswer(event.currentTarget.value)} />
    </label>
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={!answer.trim()} loading={busy}>{t('onboarding.followUp.answer')}</Button>
      <Button variant="ghost" disabled={busy} onClick={() => onAnswer(null)}>{t('onboarding.followUp.skipQuestion')}</Button>
    </div>
  </form>
}
