import { useCallback, useRef, useState } from 'react'
import { Button } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { ApiError } from '../../lib/api'
import { uploadDocument } from './api'

export type UploadState = 'queued' | 'uploading' | 'done' | 'failed' | 'canceled'

export interface UploadItem {
  id: string
  name: string
  state: UploadState
  errorKey?: string
}

function uploadErrorKey(code: string) {
  switch (code) {
    case 'QUOTA_EXCEEDED': return 'storage.error.quota'
    case 'FILE_TOO_LARGE': return 'storage.error.size'
    case 'FILE_TYPE_FORBIDDEN': return 'storage.error.type'
    case 'RATE_LIMITED': return 'auth.error.rate_limited'
    default: return 'storage.error.upload'
  }
}

export function useUploadQueue(parentId: string | undefined, onUploaded: () => void) {
  const [items, setItems] = useState<UploadItem[]>([])
  const files = useRef(new Map<string, File>())
  const pending = useRef<string[]>([])
  const controllers = useRef(new Map<string, AbortController>())
  const running = useRef(false)
  const counter = useRef(0)
  const parentRef = useRef(parentId)
  const uploadedRef = useRef(onUploaded)
  parentRef.current = parentId
  uploadedRef.current = onUploaded

  const update = useCallback((id: string, patch: Partial<UploadItem>) => {
    setItems((previous) => previous.map((item) => item.id === id ? { ...item, ...patch } : item))
  }, [])

  const run = useCallback(async () => {
    if (running.current) return
    running.current = true
    while (pending.current.length) {
      const id = pending.current.shift()
      if (!id) break
      const file = files.current.get(id)
      if (!file) continue
      const controller = new AbortController()
      controllers.current.set(id, controller)
      update(id, { state: 'uploading', errorKey: undefined })
      try {
        await uploadDocument(file, parentRef.current, controller.signal)
        files.current.delete(id)
        update(id, { state: 'done' })
        uploadedRef.current()
      } catch (error) {
        if (controller.signal.aborted) {
          files.current.delete(id)
          update(id, { state: 'canceled' })
        } else {
          const code = error instanceof ApiError ? error.code : ''
          update(id, { state: 'failed', errorKey: uploadErrorKey(code) })
        }
      } finally {
        controllers.current.delete(id)
      }
    }
    running.current = false
  }, [update])

  const addFiles = useCallback((list: FileList | File[]) => {
    const additions = Array.from(list)
    if (!additions.length) return
    const created = additions.map((file) => {
      counter.current += 1
      return { id: 'upload-' + counter.current, name: file.name, state: 'queued' as const }
    })
    created.forEach((item, index) => files.current.set(item.id, additions[index]))
    pending.current.push(...created.map((item) => item.id))
    setItems((previous) => [...previous, ...created])
    void run()
  }, [run])

  const cancel = useCallback((id: string) => {
    const controller = controllers.current.get(id)
    if (controller) {
      controller.abort()
      return
    }
    pending.current = pending.current.filter((item) => item !== id)
    files.current.delete(id)
    update(id, { state: 'canceled' })
  }, [update])

  const retry = useCallback((id: string) => {
    if (!files.current.has(id)) return
    pending.current.push(id)
    update(id, { state: 'queued', errorKey: undefined })
    void run()
  }, [run, update])

  const dismiss = useCallback((id: string) => {
    files.current.delete(id)
    pending.current = pending.current.filter((item) => item !== id)
    setItems((previous) => previous.filter((item) => item.id !== id))
  }, [])

  return {
    items,
    addFiles,
    cancel,
    retry,
    dismiss,
    active: items.some((item) => item.state === 'uploading' || item.state === 'queued'),
  }
}

export function UploadQueue({ items, onCancel, onRetry, onDismiss }: {
  items: UploadItem[]
  onCancel: (id: string) => void
  onRetry: (id: string) => void
  onDismiss: (id: string) => void
}) {
  const { t } = useI18n()
  if (!items.length) return null
  return (
    <div className="space-y-2" aria-live="polite">
      <h2 className="type-caption text-ink-2">{t('storage.uploads.title')}</h2>
      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center gap-2 rounded-sm border border-border-subtle bg-surface px-3 py-2">
            <span className="min-w-0 flex-1 break-all type-body-sm text-ink">{item.name}</span>
            <span role="status" className="type-caption text-ink-2">{t(`storage.uploads.state.${item.state}`)}</span>
            {item.state === 'uploading' ? (
              <Button size="sm" variant="ghost" onClick={() => onCancel(item.id)}>{t('storage.uploads.cancel')}</Button>
            ) : null}
            {item.state === 'queued' ? (
              <Button size="sm" variant="ghost" onClick={() => onCancel(item.id)}>{t('storage.uploads.cancel')}</Button>
            ) : null}
            {item.state === 'failed' ? (
              <Button size="sm" variant="secondary" onClick={() => onRetry(item.id)}>{t('storage.uploads.retry')}</Button>
            ) : null}
            {item.state === 'done' || item.state === 'canceled' ? (
              <Button size="sm" variant="ghost" onClick={() => onDismiss(item.id)}>{t('storage.uploads.dismiss')}</Button>
            ) : null}
            {item.errorKey ? <p role="alert" className="w-full type-caption text-error">{t(item.errorKey)}</p> : null}
          </li>
        ))}
      </ul>
    </div>
  )
}
