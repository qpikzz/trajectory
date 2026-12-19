import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Button, Card, ProgressBar } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { ApiError } from '../../lib/api'
import { uploadDocument, type Quota, type StorageNode } from './api'

function formatBytes(bytes: number, locale: string) {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte']
  const order = bytes < 1024 ? 0 : Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 3)
  return new Intl.NumberFormat(locale, {
    style: 'unit', unit: units[order], maximumFractionDigits: 1,
  }).format(bytes / 1024 ** order)
}

export function DocumentUpload({ parentId, quota, onUploaded, onUploadingChange, autoOpen = false }: {
  parentId?: string
  quota: Quota | null
  onUploaded: () => void
  onUploadingChange: (value: boolean) => void
  autoOpen?: boolean
}) {
  const { t, locale } = useI18n()
  const [uploadError, setUploadError] = useState<string>()
  const [uploading, setUploading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const uploadRef = useRef<AbortController | null>(null)

  useEffect(() => () => uploadRef.current?.abort(), [])

  useEffect(() => {
    if (!autoOpen) return
    const timer = window.setTimeout(() => inputRef.current?.click(), 0)
    return () => window.clearTimeout(timer)
  }, [autoOpen])

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || uploadRef.current) return

    const controller = new AbortController()
    uploadRef.current = controller
    setUploading(true)
    onUploadingChange(true)
    setUploadError(undefined)
    try {
      await uploadDocument(file, parentId, controller.signal)
      if (!controller.signal.aborted) onUploaded()
    } catch (error) {
      if (controller.signal.aborted) return
      const code = error instanceof ApiError ? error.code : ''
      const messages: Record<string, string> = {
        QUOTA_EXCEEDED: 'storage.error.quota',
        FILE_TOO_LARGE: 'storage.error.size',
        FILE_TYPE_FORBIDDEN: 'storage.error.type',
        RATE_LIMITED: 'auth.error.rate_limited',
      }
      setUploadError(messages[code] ?? 'storage.error.upload')
    } finally {
      uploadRef.current = null
      if (!controller.signal.aborted) {
        setUploading(false)
        onUploadingChange(false)
      }
    }
  }

  const used = quota ? quota.used_bytes + quota.reserved_bytes : 0
  return (
    <div className="space-y-2">
      <div>
        <input ref={inputRef} type="file" accept=".pdf,.docx,.md" className="hidden"
          aria-label={t('storage.upload')} onChange={(event) => void onFile(event)} />
        <Button onClick={() => inputRef.current?.click()} loading={uploading}
          disabled={!quota?.upload_allowed}>
          {t('storage.upload')}
        </Button>
      </div>
      {uploadError && <p role="alert" className="type-body-sm text-error">{t(uploadError)}</p>}
      {quota && (
        <Card className="space-y-2 border border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="type-body font-medium text-ink">{t('storage.quota.title')}</h2>
            <p className="type-body-sm text-ink-2">
              {t('storage.used', { used: formatBytes(used, locale), total: formatBytes(quota.limit_bytes, locale) })}
            </p>
          </div>
          <ProgressBar value={used} max={quota.limit_bytes} label={t('storage.quota.title')} />
          {!quota.upload_allowed && <p className="type-caption text-error">{t('storage.error.quota')}</p>}
        </Card>
      )}
    </div>
  )
}

export function DocumentStatus({ node, name }: { node: StorageNode; name: string }) {
  const { t, locale } = useI18n()
  if (!node.status) return null

  return (
    <div className="flex flex-wrap items-center gap-3 px-3 py-1">
      <span role="status" className="type-caption text-ink-2">{t('storage.status.' + node.status)}</span>
      <span className="type-caption text-ink-muted">{formatBytes(node.size_bytes, locale)}</span>
      {node.status === 'ready' && node.document_id && (
        <a className="focus-ring rounded-sm px-2 py-1 type-button text-teal-500"
          aria-label={t('storage.downloadFile', { name })}
          href={'/api/v1/storage/documents/' + encodeURIComponent(node.document_id) + '/download'}>
          {t('storage.download')}
        </a>
      )}
    </div>
  )
}
