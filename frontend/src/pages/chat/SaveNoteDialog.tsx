import { useEffect, useId, useState, type FormEvent } from 'react'
import { Button, Input, Modal } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import {
  chatErrorKey,
  listFolders,
  saveNote,
  type ChatMessage,
  type StorageFolder,
} from './chat-api'

function defaultTitle(content: string): string {
  return content.replace(/[#*_`>[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
}

function folderPaths(
  folders: StorageFolder[],
  rootLabel: string,
  locale: string,
): { id: string; label: string }[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const paths = folders.map((folder) => {
    const names: string[] = []
    let current: StorageFolder | undefined = folder
    const seen = new Set<string>()
    while (current && !seen.has(current.id) && names.length < 20) {
      seen.add(current.id)
      names.unshift(current.name || rootLabel)
      current = current.parent_id ? byId.get(current.parent_id) : undefined
    }
    return { id: folder.id, label: names.join(' / ') }
  })
  return paths.sort((left, right) => left.label.localeCompare(right.label, locale))
}

export interface SaveNoteDialogProps {
  open: boolean
  chatId: string
  message: ChatMessage | null
  onClose: () => void
  onSaved: (noteId: string) => void
}

export function SaveNoteDialog({
  open,
  chatId,
  message,
  onClose,
  onSaved,
}: SaveNoteDialogProps) {
  const { locale, t } = useI18n()
  const formId = useId()
  const [title, setTitle] = useState('')
  const [folderId, setFolderId] = useState('')
  const [folders, setFolders] = useState<StorageFolder[] | null>(null)
  const [folderError, setFolderError] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [folderAttempt, setFolderAttempt] = useState(0)

  useEffect(() => {
    if (!open) return
    setTitle(message ? defaultTitle(message.content) : '')
    setFolderId('')
    setError('')
    setBusy(false)
  }, [message, open])

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    setFolders(null)
    setFolderError('')
    listFolders(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setFolders(result)
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setFolderError(chatErrorKey(failure))
      })
    return () => controller.abort()
  }, [folderAttempt, open])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!message || busy) return
    setBusy(true)
    setError('')
    try {
      const result = await saveNote(chatId, message.id, {
        title,
        parent_id: folderId || null,
      })
      onSaved(result.note_id)
      onClose()
    } catch (failure) {
      setError(chatErrorKey(failure))
    } finally {
      setBusy(false)
    }
  }

  const options = folders ? folderPaths(folders, t('chat.save.root'), locale) : []

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('chat.save.title')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('chat.save.cancel')}
          </Button>
          <Button
            type="submit"
            form={formId}
            loading={busy}
            disabled={!message || folderError !== ''}
          >
            {t('chat.save.submit')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Input
          label={t('chat.save.titleLabel')}
          placeholder={t('chat.save.titlePlaceholder')}
          value={title}
          maxLength={80}
          hint={t('chat.save.titleHint')}
          onChange={(event) => setTitle(event.target.value)}
        />
        <div className="flex flex-col gap-2">
          <label htmlFor={`${formId}-folder`} className="type-body-sm font-medium text-ink">
            {t('chat.save.folderLabel')}
          </label>
          <select
            id={`${formId}-folder`}
            value={folderId}
            disabled={folders === null || folderError !== ''}
            onChange={(event) => setFolderId(event.target.value)}
            className="min-h-12 w-full rounded-sm border border-border bg-surface px-3 type-body text-ink focus-ring disabled:text-ink-muted"
          >
            <option value="">{t('chat.save.root')}</option>
            {options.map((folder) => (
              <option key={folder.id} value={folder.id}>{folder.label}</option>
            ))}
          </select>
          {folders === null && folderError === '' ? (
            <p role="status" className="type-caption text-ink-muted">
              {t('chat.save.foldersLoading')}
            </p>
          ) : null}
          {folderError ? (
            <div className="flex flex-wrap items-center gap-2">
              <p role="alert" className="type-caption text-error">{t(folderError)}</p>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setFolderAttempt((value) => value + 1)}
              >
                {t('common.actions.retry')}
              </Button>
            </div>
          ) : null}
        </div>
        {error ? <p role="alert" className="type-body-sm text-error">{t(error)}</p> : null}
      </form>
    </Modal>
  )
}
