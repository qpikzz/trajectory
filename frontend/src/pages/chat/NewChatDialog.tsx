import { useEffect, useId, useState, type FormEvent } from 'react'
import { Button, Input, Modal } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { listSubjects, type Subject } from '../schedule/api'
import {
  CHAT_BASE_TOPICS,
  chatErrorKey,
  createChat,
  normalizeChatName,
  type ChatSummary,
  type ChatTemplateId,
} from './chat-api'

export interface NewChatDialogProps {
  open: boolean
  onClose: () => void
  onCreated: (chat: ChatSummary) => void
}

const SUBJECT_PREFIX = 'subject:'

export function NewChatDialog({ open, onClose, onCreated }: NewChatDialogProps) {
  const { t } = useI18n()
  const formId = useId()
  const [name, setName] = useState('')
  const [topic, setTopic] = useState<string>('general')
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [error, setError] = useState('')
  const [nameError, setNameError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setName('')
    setTopic('general')
    setError('')
    setNameError('')
    setBusy(false)
    const controller = new AbortController()
    setSubjects([])
    listSubjects(controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) setSubjects(items)
      })
      .catch(() => {
        if (!controller.signal.aborted) setSubjects([])
      })
    return () => controller.abort()
  }, [open])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const normalized = normalizeChatName(name)
    if (!normalized || normalized.length > 80) {
      setNameError(t('chat.new.errors.name'))
      return
    }
    setNameError('')
    setError('')
    setBusy(true)
    try {
      const created = topic.startsWith(SUBJECT_PREFIX)
        ? await createChat({
            name: normalized,
            subject_id: topic.slice(SUBJECT_PREFIX.length),
          })
        : await createChat({
            name: normalized,
            template_id: topic as ChatTemplateId,
          })
      onCreated(created)
      onClose()
    } catch (failure) {
      setError(chatErrorKey(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('chat.new.title')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('chat.new.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            {t('chat.new.submit')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Input
          label={t('chat.new.nameLabel')}
          placeholder={t('chat.new.namePlaceholder')}
          value={name}
          maxLength={80}
          required
          autoComplete="off"
          error={nameError || undefined}
          onChange={(event) => {
            setName(event.target.value)
            if (nameError) setNameError('')
          }}
        />
        <div className="flex flex-col gap-2">
          <label htmlFor={`${formId}-template`} className="type-body-sm font-medium text-ink">
            {t('chat.new.topicLabel')}
          </label>
          <select
            id={`${formId}-template`}
            value={topic}
            onChange={(event) => setTopic(event.target.value)}
            className="min-h-12 w-full rounded-sm border border-border bg-surface px-3 type-body text-ink focus-ring"
          >
            {CHAT_BASE_TOPICS.map((id) => (
              <option key={id} value={id}>
                {t(`chat.template.${id}`)}
              </option>
            ))}
            {subjects.length ? (
              <optgroup label={t('chat.new.subjects')}>
                {subjects.map((subject) => (
                  <option key={subject.id} value={`${SUBJECT_PREFIX}${subject.id}`}>
                    {subject.name}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
          <p className="type-caption text-ink-muted">{t('chat.new.topicHint')}</p>
        </div>
        {error ? <p role="alert" className="type-body-sm text-error">{t(error)}</p> : null}
      </form>
    </Modal>
  )
}
