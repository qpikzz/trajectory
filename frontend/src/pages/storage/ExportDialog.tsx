import { useEffect, useState, type FormEvent } from 'react'
import { Button, Modal, PasswordInput } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { ApiError } from '../../lib/api'
import { createExport, getExport, requestExportLink, type ExportJob, type ExportLink } from './api'
import { formatBytes, formatDate } from './format'

function exportErrorKey(error: unknown) {
  if (!(error instanceof ApiError)) return 'storage.export.error.request'
  switch (error.code) {
    case 'REAUTH_REQUIRED': return 'storage.export.error.reauth'
    case 'RATE_LIMITED': return 'storage.export.error.rate'
    case 'EXPORT_NOT_READY': return 'storage.export.error.notReady'
    case 'EXPORT_EXPIRED': return 'storage.export.error.expired'
    case 'EXPORT_TOO_LARGE': return 'storage.export.error.tooLarge'
    default: return 'storage.export.error.request'
  }
}

export function ExportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, locale } = useI18n()
  const [job, setJob] = useState<ExportJob | null>(null)
  const [password, setPassword] = useState('')
  const [link, setLink] = useState<ExportLink | null>(null)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [linking, setLinking] = useState(false)
  const [polling, setPolling] = useState(false)

  useEffect(() => {
    if (!open) {
      setLink(null)
      setPassword('')
      return
    }
    const pending = job?.status === 'queued' || job?.status === 'processing'
    if (!pending) return
    const timer = window.setTimeout(() => {
      getExport(job.export_id)
        .then((next) => setJob(next))
        .catch((failure) => setError(exportErrorKey(failure)))
        .finally(() => setPolling(false))
    }, 1500)
    setPolling(true)
    return () => window.clearTimeout(timer)
  }, [open, job])

  async function start() {
    if (creating) return
    setCreating(true)
    setError('')
    setLink(null)
    try {
      const created = await createExport()
      setJob({
        export_id: created.export_id, status: created.status, size_bytes: 0,
        created_at: new Date().toISOString(), expires_at: '', failure_code: null,
      })
    } catch (failure) {
      setError(exportErrorKey(failure))
    } finally {
      setCreating(false)
    }
  }

  async function issueLink(event: FormEvent) {
    event.preventDefault()
    if (!job || !password || linking) return
    setLinking(true)
    setError('')
    try {
      setLink(await requestExportLink(job.export_id, password))
      setPassword('')
    } catch (failure) {
      setError(exportErrorKey(failure))
    } finally {
      setLinking(false)
    }
  }

  const status = job?.status
  return (
    <Modal open={open} onClose={onClose} title={t('storage.export.title')}>
      <div className="space-y-4">
        <p className="type-body-sm text-ink-2">{t('storage.export.description')}</p>
        {!job ? (
          <Button onClick={() => void start()} loading={creating}>{t('storage.export.create')}</Button>
        ) : null}
        {job ? (
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 type-body-sm">
            <dt className="text-ink-2">{t('storage.export.status')}</dt>
            <dd className="text-ink">
              <span role="status">{t(`storage.export.state.${status}`)}</span>
              {polling ? ' …' : null}
            </dd>
            {job.size_bytes ? <>
              <dt className="text-ink-2">{t('storage.export.size')}</dt>
              <dd className="text-ink">{formatBytes(job.size_bytes, locale)}</dd>
            </> : null}
            {job.expires_at ? <>
              <dt className="text-ink-2">{t('storage.export.expires')}</dt>
              <dd className="text-ink">{formatDate(job.expires_at, locale)}</dd>
            </> : null}
          </dl>
        ) : null}
        {status === 'failed' || status === 'expired' ? (
          <p role="alert" className="type-body-sm text-error">
            {t(status === 'expired' ? 'storage.export.error.expired' : 'storage.export.error.failed')}
          </p>
        ) : null}
        {status === 'ready' && !link ? (
          <form className="space-y-3" onSubmit={(event) => void issueLink(event)}>
            <PasswordInput
              label={t('storage.export.password')}
              hint={t('storage.export.passwordHint')}
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            <Button type="submit" loading={linking}>{t('storage.export.getLink')}</Button>
          </form>
        ) : null}
        {link ? (
          <div className="space-y-2">
            <p className="type-body-sm text-ink-2">{t('storage.export.linkReady', { expires: formatDate(link.expires_at, locale) })}</p>
            <a
              className="focus-ring inline-flex min-h-11 items-center rounded-sm bg-teal-500 px-4 type-button text-ink-on-teal"
              href={link.download_url}
              download
              onClick={() => window.setTimeout(() => setLink(null), 0)}
            >
              {t('storage.export.download')}
            </a>
            <p className="type-caption text-ink-muted">{t('storage.export.linkOnce')}</p>
          </div>
        ) : null}
        {error ? <p role="alert" className="type-body-sm text-error">{t(error)}</p> : null}
      </div>
    </Modal>
  )
}
