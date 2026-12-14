import { useState } from 'react'
import { Button, Icon } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import {
  chatErrorKey,
  confirmAgentAction,
  rollbackAgentAction,
  type AgentAction,
} from './chat-api'

const TOOL_FIELDS: Record<string, string[]> = {
  create_note: ['title'],
  update_note: ['title', 'markdown'],
  update_user_description: ['description'],
  update_personalization: ['preferences', 'description'],
  edit_plan: ['week_start', 'tasks', 'confirmed'],
}

function formatValue(
  key: string,
  value: unknown,
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  if (value === null || value === undefined || value === '') {
    return t('chat.confirmation.none')
  }
  if (key === 'tasks' && Array.isArray(value)) {
    return t('chat.confirmation.taskCount', { count: value.length })
  }
  if (key === 'markdown' && typeof value === 'string') {
    return t('chat.confirmation.charCount', { count: value.length })
  }
  if (typeof value === 'boolean') {
    return t(value ? 'chat.confirmation.yes' : 'chat.confirmation.no')
  }
  if (Array.isArray(value)) {
    return t('chat.confirmation.itemCount', { count: value.length })
  }
  if (typeof value === 'object') {
    const encoded = JSON.stringify(value)
    return encoded.length > 120 ? `${encoded.slice(0, 117)}…` : encoded
  }
  const text = String(value)
  return text.length > 120 ? `${text.slice(0, 117)}…` : text
}

function fieldsFor(action: AgentAction): string[] {
  const fields = TOOL_FIELDS[action.tool]
  if (fields) return fields
  const keys = new Set([
    ...Object.keys(action.before ?? {}),
    ...Object.keys(action.after ?? {}),
  ])
  return [...keys].filter((key) => !['version', 'token_count', 'note_id', 'id'].includes(key))
}

function Values({
  action,
  side,
  fields,
}: {
  action: AgentAction
  side: 'before' | 'after'
  fields: string[]
}) {
  const { t } = useI18n()
  const values = action[side]
  if (!values) {
    return (
      <p className="type-body-sm text-ink-muted">{t('chat.confirmation.none')}</p>
    )
  }
  return (
    <dl className="flex flex-col gap-2">
      {fields.map((field) => (
        <div key={field} className="flex flex-col gap-0.5">
          <dt className="type-caption text-ink-muted">
            {t(`chat.confirmation.fields.${field}`)}
          </dt>
          <dd className="break-words type-body-sm text-ink">
            {formatValue(field, values[field], t)}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export interface AgentConfirmationCardProps {
  action: AgentAction
  chatId: string
  onUpdate: (action: AgentAction) => void
}

export function AgentConfirmationCard({
  action,
  chatId,
  onUpdate,
}: AgentConfirmationCardProps) {
  const { t } = useI18n()
  const [busy, setBusy] = useState<'confirm' | 'reject' | 'rollback' | null>(null)
  const [error, setError] = useState('')
  const fields = fieldsFor(action)
  const tool = t(`chat.confirmation.tools.${action.tool}`)

  async function decide(decision: 'confirm' | 'reject') {
    if (busy) return
    setBusy(decision)
    setError('')
    try {
      onUpdate(await confirmAgentAction(chatId, action.id, decision))
    } catch (failure) {
      setError(chatErrorKey(failure))
    } finally {
      setBusy(null)
    }
  }

  async function rollback() {
    if (busy) return
    setBusy('rollback')
    setError('')
    try {
      onUpdate(await rollbackAgentAction(chatId, action.id))
    } catch (failure) {
      setError(chatErrorKey(failure))
    } finally {
      setBusy(null)
    }
  }

  return (
    <section
      aria-label={t('chat.confirmation.title', { tool })}
      className="flex flex-col gap-3 rounded-md border border-border bg-bg-raised p-3"
    >
      <header className="flex items-start gap-2">
        <span className="mt-0.5 text-teal-500">
          <Icon name="check" size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="type-body font-medium text-ink">
            {t('chat.confirmation.title', { tool })}
          </h3>
          <p className="type-caption text-ink-muted">
            {t(`chat.confirmation.status.${action.status}`)}
          </p>
        </div>
      </header>

      {action.tainted ? (
        <p role="alert" className="rounded-sm bg-warning-100 p-2 type-body-sm text-ink">
          {t('chat.confirmation.tainted')}
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-sm bg-bg-base p-2">
          <h4 className="mb-1 type-caption font-medium uppercase tracking-wide text-ink-muted">
            {t('chat.confirmation.before')}
          </h4>
          <Values action={action} side="before" fields={fields} />
        </div>
        <div className="rounded-sm bg-bg-base p-2">
          <h4 className="mb-1 type-caption font-medium uppercase tracking-wide text-ink-muted">
            {t('chat.confirmation.after')}
          </h4>
          <Values action={action} side="after" fields={fields} />
        </div>
      </div>

      {error ? <p role="alert" className="type-body-sm text-error">{t(error)}</p> : null}

      {action.confirmation_required ? (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            loading={busy === 'confirm'}
            disabled={busy !== null}
            onClick={() => void decide('confirm')}
          >
            {t('chat.confirmation.accept')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            loading={busy === 'reject'}
            disabled={busy !== null}
            onClick={() => void decide('reject')}
          >
            {t('chat.confirmation.reject')}
          </Button>
        </div>
      ) : action.rollback_available ? (
        <div>
          <Button
            size="sm"
            variant="secondary"
            loading={busy === 'rollback'}
            disabled={busy !== null}
            onClick={() => void rollback()}
          >
            {t('chat.confirmation.rollback')}
          </Button>
        </div>
      ) : null}
    </section>
  )
}
