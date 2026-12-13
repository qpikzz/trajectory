import { useEffect, useState } from 'react'
import { Button, Modal } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { storageErrorKey } from '../app/storage-api'
import { getSystemFile, getSystemFiles, systemDownloadUrl, type SystemFile, type SystemFileContent } from './api'

export function SystemDataPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n()
  const [files, setFiles] = useState<SystemFile[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [selected, setSelected] = useState<SystemFileContent | null>(null)
  const [contentLoading, setContentLoading] = useState(false)
  const [contentError, setContentError] = useState('')

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    setLoading(true)
    setError('')
    getSystemFiles(controller.signal).then((items) => {
      if (controller.signal.aborted) return
      setFiles(items)
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(storageErrorKey(failure))
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [open, revision])

  useEffect(() => {
    if (!open || !selected) return
    const controller = new AbortController()
    setContentLoading(true)
    setContentError('')
    getSystemFile(selected.id, controller.signal).then((content) => {
      if (!controller.signal.aborted) setSelected(content)
    }).catch((failure) => {
      if (!controller.signal.aborted) setContentError(storageErrorKey(failure))
    }).finally(() => {
      if (!controller.signal.aborted) setContentLoading(false)
    })
    return () => controller.abort()
  }, [open, selected?.id])

  const title = t('storage.system.my_data')
  return (
    <Modal open={open} onClose={onClose} title={title} className="md:max-w-reading">
      <p className="type-body-sm text-ink-2">{t('storage.system.description')}</p>
      {loading ? <p role="status" className="mt-3 type-body-sm text-ink-2">{t('common.states.loading')}</p> : null}
      {error ? (
        <div role="alert" className="mt-3 space-y-2">
          <p className="type-body-sm text-error">{t(error)}</p>
          <Button size="sm" variant="secondary" onClick={() => setRevision((value) => value + 1)}>{t('storage.retry')}</Button>
        </div>
      ) : null}
      {!loading && !error && files?.length === 0 ? <p className="mt-3 type-body-sm text-ink-2">{t('storage.system.empty')}</p> : null}
      {files?.length ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {files.map((file) => (
            <li key={file.id}>
              <Button
                size="sm"
                variant={selected?.id === file.id ? 'primary' : 'secondary'}
                aria-pressed={selected?.id === file.id}
                onClick={() => setSelected((previous) => previous?.id === file.id ? previous : { ...file, content: '' })}
              >
                {file.name_key ? t(file.name_key) : file.file_name}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {selected ? (
        <section className="mt-4 space-y-2" aria-label={selected.name_key ? t(selected.name_key) : selected.file_name}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="type-body font-medium text-ink">{selected.name_key ? t(selected.name_key) : selected.file_name}</h3>
            <a
              className="focus-ring inline-flex min-h-9 items-center rounded-sm px-2 type-button text-teal-500"
              href={systemDownloadUrl(selected.id)}
              download
            >
              {t('storage.download')}
            </a>
          </div>
          <p className="type-caption text-ink-muted">{t('storage.system.readonly')}</p>
          {contentLoading ? <p role="status" className="type-body-sm text-ink-2">{t('common.states.loading')}</p> : null}
          {contentError ? <p role="alert" className="type-body-sm text-error">{t(contentError)}</p> : null}
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-sm border border-border-subtle bg-surface p-3 type-body-sm text-ink">
            {selected.content}
          </pre>
        </section>
      ) : null}
    </Modal>
  )
}
