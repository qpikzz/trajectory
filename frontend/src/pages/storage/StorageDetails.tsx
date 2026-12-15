import { Button, ProgressBar } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import type { Subject } from '../schedule/api'
import type { DocumentMetadata, StorageNode } from './api'
import { documentDownloadUrl } from './api'
import type { FileIconId } from './file-icons'
import { FileIconPicker } from './FileIconPicker'
import { formatBytes, formatDate } from './format'
import { entryId, entryKind, entryLabel, type Entry } from './storage-types'

export function StorageDetails({ entry, metadata, metadataLoading, metadataError, subjects, readOnly = false, onOpen, onRename, onMove, onDelete, onIndex, onSaveMetadata }: {
  entry: Entry
  metadata: DocumentMetadata | null
  metadataLoading: boolean
  metadataError: string
  subjects: Subject[]
  readOnly?: boolean
  onOpen: () => void
  onRename: () => void
  onMove: () => void
  onDelete: () => void
  onIndex: (indexed: boolean) => void
  onSaveMetadata: (fields: { icon?: FileIconId | null; tags?: string[]; subject_ids?: string[] }) => void
}) {
  const { t, locale } = useI18n()
  const kind = entryKind(entry)
  const node = entry.kind === 'node' ? entry.node : null
  const document = node?.kind === 'document' && node.document_id ? node : null
  const system = Boolean(node?.is_system)
  const documentId = document?.document_id
  const size = metadata?.size_bytes ?? node?.size_bytes ?? 0
  const status = metadata?.status ?? node?.status ?? null
  const editable = !system && !readOnly
  const date = metadata?.updated_at ?? node?.updated_at ?? null
  const tags = entry.kind === 'note' ? entry.note.tags ?? [] : node?.tags ?? []
  const subjectIds = entry.kind === 'note' ? entry.note.subject_ids ?? [] : node?.subject_ids ?? []
  const icon = entry.kind === 'note' ? entry.note.icon : node?.icon
  const currentIcon = icon ?? (kind === 'note' ? 'notes' : 'fileText')
  const typeLabel = kind === 'document'
    ? t(`storage.documentType.${metadata?.document_type ?? 'other'}`)
    : t(`storage.kind.${kind}`)

  const failureKey = metadata?.failure_code === 'DOCUMENT_QUARANTINED'
    ? 'storage.details.reason.quarantined'
    : metadata?.failure_code === 'DOCUMENT_PROCESSING_FAILED'
      ? 'storage.details.reason.failed'
      : null

  return (
    <div className="space-y-4">
      <div>
        <h2 className="break-all type-title text-ink">{entryLabel(entry, t)}</h2>
        {system ? <p className="type-caption text-ink-muted">{t('storage.details.readonly')}</p> : null}
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 type-body-sm">
        <dt className="text-ink-2">{t('storage.details.type')}</dt>
        <dd className="text-ink">{typeLabel}</dd>
        {kind === 'document' ? <>
          <dt className="text-ink-2">{t('storage.details.size')}</dt>
          <dd className="text-ink">{formatBytes(size, locale)}</dd>
          <dt className="text-ink-2">{t('storage.details.status')}</dt>
          <dd className="text-ink">{status ? t(`storage.status.${status}`) : '—'}</dd>
        </> : null}
        <dt className="text-ink-2">{t('storage.details.date')}</dt>
        <dd className="text-ink">{date ? formatDate(date, locale) : '—'}</dd>
        {kind === 'document' ? <>
          <dt className="text-ink-2">{t('storage.details.indexed')}</dt>
          <dd className="text-ink">{metadata ? (metadata.indexed ? t('storage.details.indexedYes') : t('storage.details.indexedNo')) : '—'}</dd>
          <dt className="text-ink-2">{t('storage.details.source')}</dt>
          <dd className="break-all text-ink">{node?.name ?? '—'}</dd>
        </> : null}
      </dl>
      {editable ? (
        <div className="space-y-3 rounded-sm border border-border-subtle bg-bg-raised p-3">
          {kind !== 'folder' ? (
            <FileIconPicker
              value={currentIcon}
              onChange={(next) => onSaveMetadata({ icon: next })}
            />
          ) : null}
          <label className="flex flex-col gap-1 type-body-sm font-medium text-ink">
            {t('storage.details.tags')}
            <input
              key={entryId(entry) + ':' + tags.join('|')}
              aria-label={t('storage.details.tags')}
              defaultValue={tags.join(', ')}
              onBlur={(event) => {
                const next = event.target.value.split(',')
                  .map((tag) => tag.trim())
                  .filter(Boolean)
                  .filter((tag, index, values) => values.indexOf(tag) === index)
                if (next.join('|') !== tags.join('|')) onSaveMetadata({ tags: next })
              }}
              className="min-h-11 rounded-sm border border-border bg-surface px-3 type-body text-ink focus-ring"
            />
            <span className="type-caption font-normal text-ink-muted">{t('storage.details.tagsHint')}</span>
          </label>
          <fieldset>
            <legend className="type-body-sm font-medium text-ink">{t('storage.details.subjects')}</legend>
            {subjects.length ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {subjects.map((subject) => (
                  <label key={subject.id} className="inline-flex min-h-9 items-center gap-2 rounded-sm border border-border px-2 type-body-sm text-ink">
                    <input
                      type="checkbox"
                      className="size-4 accent-teal-500"
                      defaultChecked={subjectIds.includes(subject.id)}
                      onChange={(event) => onSaveMetadata({
                        subject_ids: event.target.checked
                          ? [...subjectIds, subject.id]
                          : subjectIds.filter((id) => id !== subject.id),
                      })}
                    />
                    {subject.name}
                  </label>
                ))}
              </div>
            ) : <p className="mt-1 type-caption text-ink-muted">{t('storage.details.subjectsEmpty')}</p>}
          </fieldset>
        </div>
      ) : tags.length ? (
        <div className="flex flex-wrap gap-2">
          {tags.map((tag) => <span key={tag} className="rounded-pill bg-bg-raised px-2 type-caption text-ink-2">#{tag}</span>)}
        </div>
      ) : null}
      {metadataLoading ? <p role="status" className="type-caption text-ink-muted">{t('common.states.loading')}</p> : null}
      {metadataError ? <p role="alert" className="type-caption text-error">{t(metadataError)}</p> : null}
      {failureKey ? <p role="alert" className="type-body-sm text-error">{t(failureKey)}</p> : null}
      {kind === 'document' && status !== 'ready' && status ? (
        <p className="type-caption text-ink-muted">
          {status === 'quarantined' ? t('storage.details.reason.quarantined') : null}
          {status === 'failed' ? t('storage.details.reason.failed') : null}
        </p>
      ) : null}
      {kind === 'document' ? <ProgressBar value={status === 'ready' ? 100 : status === 'parsing' ? 66 : status === 'scanning' ? 33 : 0} label={t('storage.details.progress')} showValue={false} /> : null}
      <div className="flex flex-wrap gap-2">
        {kind === 'document' && status === 'ready' && documentId ? (
          <a
            className="focus-ring inline-flex min-h-11 items-center rounded-sm bg-teal-500 px-4 type-button text-ink-on-teal"
            href={documentDownloadUrl(documentId)}
            download
          >
            {t('storage.download')}
          </a>
        ) : null}
        {kind !== 'document' ? <Button variant="secondary" onClick={onOpen}>{t('storage.open')}</Button> : null}
        {editable ? <>
          <Button variant="ghost" onClick={onRename}>{t('storage.rename')}</Button>
          <Button variant="ghost" onClick={onMove}>{t('storage.move')}</Button>
          <Button variant="ghost" onClick={onDelete}>{t('storage.remove')}</Button>
        </> : null}
        {kind === 'document' && editable && status === 'ready' ? (
          <Button variant="ghost" onClick={() => onIndex(!(metadata?.indexed ?? false))}>
            {metadata?.indexed ? t('storage.details.excludeIndex') : t('storage.details.includeIndex')}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

export function selectedDocument(entry: Entry): { node: StorageNode; documentId: string } | null {
  if (entry.kind !== 'node' || entry.node.kind !== 'document' || !entry.node.document_id) return null
  return { node: entry.node, documentId: entry.node.document_id }
}

export { entryId }
