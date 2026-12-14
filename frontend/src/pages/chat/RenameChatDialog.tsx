import { useEffect, useId, useState, type FormEvent } from 'react'
import { Button, Input, Modal } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import {
  chatErrorKey,
  normalizeChatName,
  renameChat,
  type ChatSummary,
} from './chat-api'

export interface RenameChatDialogProps {
  open: boolean
  chat: ChatSummary | null
  onClose: () => void
  onRenamed: (chat: ChatSummary) => void
}

export function RenameChatDialog({
  open,
  chat,
  onClose,
  onRenamed,
}: RenameChatDialogProps) {
  const { t } = useI18n()
  const formId = useId()
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [nameError, setNameError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(chat?.name ?? '')
    setError('')
    setNameError('')
    setBusy(false)
  }, [chat, open])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!chat || busy) return
    const normalized = normalizeChatName(name)
    if (!normalized || normalized.length > 80) {
      setNameError(t('chat.rename.errors.name'))
      return
    }
    setNameError('')
    setError('')
    setBusy(true)
    try {
      const updated = await renameChat(chat.id, normalized)
      onRenamed(updated)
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
      title={t('chat.rename.title')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('chat.rename.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            {t('chat.rename.submit')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Input
          label={t('chat.rename.nameLabel')}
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
        {error ? <p role="alert" className="type-body-sm text-error">{t(error)}</p> : null}
      </form>
    </Modal>
  )
}
