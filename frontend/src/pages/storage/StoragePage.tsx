import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { useAuth } from '../../auth/useAuth'
import { Button, Card, EmptyState, Icon, ProgressBar, Skeleton } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { ApiError } from '../../lib/api'
import { getStorage, uploadDocument, type StorageNode } from './api'

type StorageView = Awaited<ReturnType<typeof getStorage>>
const pending = new Set(['uploaded', 'scanning', 'parsing'])

function formatBytes(bytes: number, locale: string) {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte']
  const order = bytes < 1024 ? 0 : Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 3)
  return new Intl.NumberFormat(locale, {
    style: 'unit', unit: units[order], maximumFractionDigits: 1,
  }).format(bytes / 1024 ** order)
}

function DocumentStorage() {
  const { t, locale } = useI18n()
  const [folders, setFolders] = useState<StorageNode[]>([])
  const [view, setView] = useState<StorageView | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [uploadError, setUploadError] = useState<string>()
  const [uploading, setUploading] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const uploadRef = useRef<AbortController | null>(null)
  const parentId = folders.at(-1)?.id

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    async function load() {
      try {
        const updated = await getStorage(parentId, controller.signal)
        if (controller.signal.aborted) return
        setView(updated)
        setLoadError(false)
        if (updated.nodes.some((node) => node.status && pending.has(node.status))) {
          timer = setTimeout(() => void load(), 1500)
        }
      } catch {
        if (!controller.signal.aborted) setLoadError(true)
      }
    }
    void load()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [parentId, refresh])

  useEffect(() => () => uploadRef.current?.abort(), [])

  function navigate(next: StorageNode[]) {
    setView(null)
    setLoadError(false)
    setUploadError(undefined)
    setFolders(next)
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || uploadRef.current) return

    const controller = new AbortController()
    uploadRef.current = controller
    setUploading(true)
    setUploadError(undefined)
    try {
      await uploadDocument(file, parentId, controller.signal)
      if (!controller.signal.aborted) setRefresh((value) => value + 1)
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
      if (!controller.signal.aborted) setUploading(false)
    }
  }

  const used = view ? view.quota.used_bytes + view.quota.reserved_bytes : 0

  return (
    <div className="mx-auto w-full max-w-reading space-y-5 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="type-h2 text-ink">{t('app.sections.storage')}</h1>
        <input ref={inputRef} type="file" accept=".pdf,.docx,.md" className="hidden"
          aria-label={t('storage.upload')} onChange={(event) => void onFile(event)} />
        <Button onClick={() => inputRef.current?.click()} loading={uploading}
          disabled={!view?.quota.upload_allowed}>
          {t('storage.upload')}
        </Button>
      </div>
      {uploadError && <p role="alert" className="type-body-sm text-error">{t(uploadError)}</p>}
      {view && (
        <Card className="space-y-2 border border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="type-body font-medium text-ink">{t('storage.quota')}</h2>
            <p className="type-body-sm text-ink-2">
              {t('storage.used', { used: formatBytes(used, locale), total: formatBytes(view.quota.limit_bytes, locale) })}
            </p>
          </div>
          <ProgressBar value={used} max={view.quota.limit_bytes} label={t('storage.quota')} />
          {!view.quota.upload_allowed && <p className="type-caption text-error">{t('storage.error.quota')}</p>}
        </Card>
      )}
      <Card className="space-y-3 border border-border">
        <nav className="flex flex-wrap items-center gap-1" aria-label={t('storage.path')}>
          <Button size="sm" variant="ghost" disabled={uploading || folders.length === 0} onClick={() => navigate([])}>
            {t('storage.root')}
          </Button>
          {folders.map((folder, index) => (
            <Button key={folder.id} size="sm" variant="ghost" disabled={uploading || index === folders.length - 1}
              onClick={() => navigate(folders.slice(0, index + 1))}>
              {folder.name}
            </Button>
          ))}
        </nav>
        {loadError && (
          <div className="space-y-2">
            <p role="alert" className="type-body-sm text-error">{t('storage.error.load')}</p>
            <Button variant="secondary" onClick={() => setRefresh((value) => value + 1)}>{t('storage.retry')}</Button>
          </div>
        )}
        {!view && !loadError && <Skeleton className="h-10 w-full" />}
        {view && view.nodes.length === 0 && <EmptyState title={t('storage.empty')} />}
        {view && view.nodes.length > 0 && (
          <ul className="divide-y divide-border">
            {view.nodes.map((node) => {
              const name = node.name_key ? t(node.name_key) : node.name
              return (
                <li key={node.id} className="flex min-h-12 flex-wrap items-center justify-between gap-2 py-2">
                  {node.kind === 'folder' && !node.is_system ? (
                    <Button size="sm" variant="ghost" disabled={uploading}
                      leadingIcon={<Icon name="storage" />} onClick={() => navigate([...folders, node])}>
                      <span className="break-all">{name}</span>
                    </Button>
                  ) : <span className="min-w-0 break-all type-body-sm text-ink">{name}</span>}
                  {node.status && (
                    <div className="flex flex-wrap items-center gap-3">
                      <span role="status" className="type-caption text-ink-2">
                        {t('storage.status.' + node.status)}
                      </span>
                      <span className="type-caption text-ink-muted">{formatBytes(node.size_bytes, locale)}</span>
                      {node.status === 'ready' && node.document_id && (
                        <a className="focus-ring rounded-sm px-2 py-1 type-button text-teal-500"
                          aria-label={t('storage.downloadFile', { name: name ?? '' })}
                          href={'/api/v1/storage/documents/' + node.document_id + '/download'}>
                          {t('storage.download')}
                        </a>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}

export function StoragePage() {
  const { user } = useAuth()
  return user ? <DocumentStorage key={user.id} /> : null
}
