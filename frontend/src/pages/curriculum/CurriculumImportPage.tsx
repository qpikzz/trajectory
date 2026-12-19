import { useCallback, useEffect, useState } from 'react'
import { Button, Card, Input, Skeleton } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { ApiError, readJson } from '../../lib/api'
import { getStorageNodes, uploadDocument, type StorageNode } from '../storage/api'
import { createImport, confirmImport, getImport, updateProposal, type CurriculumImport, type CurriculumProposal, type ImportType } from './api'

const types: ImportType[] = ['plan', 'rpd', 'textbook', 'schedule_image', 'other']

function errorKey(error: unknown) {
  if (!(error instanceof ApiError)) return 'curriculum.errors.request'
  return `curriculum.errors.${error.code.toLowerCase()}`
}

async function collectDocuments(parentId?: string, depth = 0): Promise<StorageNode[]> {
  if (depth > 4) return []
  const { nodes } = await getStorageNodes(parentId)
  const documents: StorageNode[] = []
  for (const node of nodes) {
    if (node.kind === 'document' && node.document_id) documents.push(node)
    if (node.kind === 'folder' && !node.is_system) {
      documents.push(...await collectDocuments(node.id, depth + 1))
    }
  }
  return documents
}

export function CurriculumImportPage() {
  const { t } = useI18n()
  const [documents, setDocuments] = useState<StorageNode[]>([])
  const [documentId, setDocumentId] = useState('')
  const [type, setType] = useState<ImportType>('plan')
  const [current, setCurrent] = useState<CurriculumImport | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const describeError = useCallback((failure: unknown) => {
    const key = errorKey(failure)
    const text = t(key)
    return text === key ? t('curriculum.errors.request') : text
  }, [t])

  const loadDocuments = useCallback(() => {
    setLoading(true)
    return collectDocuments().then((items) => {
      setDocuments(items)
      setLoading(false)
    }).catch(() => setLoading(false))
  }, [])

  useEffect(() => { void loadDocuments() }, [loadDocuments])

  async function upload(file: File) {
    setBusy(true); setError(''); setNotice('')
    try {
      const response = await uploadDocument(file, undefined, new AbortController().signal, type)
      const uploaded = await readJson<{ document_id?: string }>(response)
      if (uploaded.document_id) setDocumentId(uploaded.document_id)
      setNotice(t('curriculum.uploaded'))
      for (let attempt = 0; attempt < 15; attempt += 1) {
        const items = await collectDocuments()
        setDocuments(items)
        const target = items.find((item) => item.document_id === uploaded.document_id)
        if (target?.status === 'ready') break
        if (target?.status === 'failed' || target?.status === 'quarantined') break
        await new Promise((resolve) => setTimeout(resolve, 1000))
      }
      setLoading(false)
    } catch (failure) { setError(describeError(failure)) } finally { setBusy(false) }
  }

  async function startImport() {
    if (!documentId) return
    setBusy(true); setError(''); setNotice('')
    try {
      const started = await createImport(documentId, type)
      let result = await getImport(started.import_id)
      for (let attempt = 0; attempt < 10 && result.status === 'parsing'; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 250))
        result = await getImport(started.import_id)
      }
      setCurrent(result)
      if (result.status === 'failed') setError(t('curriculum.errors.import_failed'))
    } catch (failure) { setError(describeError(failure)) } finally { setBusy(false) }
  }

  async function saveProposal(proposal: CurriculumProposal) {
    setBusy(true); setError('')
    try {
      const updated = await updateProposal(current!.import_id, proposal)
      setCurrent((value) => value && ({ ...value, proposals: value.proposals.map((item) => item.proposal_id === updated.proposal_id ? updated : item) }))
    } catch (failure) { setError(describeError(failure)) } finally { setBusy(false) }
  }

  async function confirm() {
    if (!current || current.proposals.some((item) => item.decision === 'pending')) return
    setBusy(true); setError('')
    try {
      await confirmImport(current.import_id, current.proposals)
      setCurrent({ ...current, status: 'confirmed' })
      setNotice(t('curriculum.confirmed'))
    } catch (failure) { setError(describeError(failure)) } finally { setBusy(false) }
  }

  return <div className="study-page space-y-5">
    <header className="study-heading">
      <h1 className="type-h1 text-ink">{t('app.sections.import')}</h1>
      <p className="type-body-sm text-ink-2">{t('curriculum.description')}</p>
    </header>
    <Card className="study-panel space-y-4">
      <h2 className="type-h3">{t('curriculum.source.title')}</h2>
      <label className="block space-y-1 type-body-sm"><span>{t('curriculum.source.document')}</span>
        {loading ? <Skeleton className="h-11 w-full" /> : <select className="focus-ring min-h-11 w-full rounded-sm border border-border bg-bg-base px-3" value={documentId} onChange={(event) => setDocumentId(event.target.value)}>
          <option value="">{t('curriculum.source.choose')}</option>
          {documents.map((node) => <option key={node.document_id} value={node.document_id}>{node.name ?? node.name_key} ({node.status})</option>)}
        </select>}
      </label>
      <label className="block space-y-1 type-body-sm"><span>{t('curriculum.source.type')}</span>
        <select className="focus-ring min-h-11 w-full rounded-sm border border-border bg-bg-base px-3" value={type} onChange={(event) => setType(event.target.value as ImportType)}>{types.map((item) => <option key={item} value={item}>{t(`curriculum.types.${item}`)}</option>)}</select>
      </label>
      <label className="focus-ring inline-flex min-h-11 cursor-pointer items-center rounded-sm border border-border px-4 type-button">
        {t('curriculum.source.upload')}<input className="sr-only" type="file" accept=".pdf,.docx,.md" onChange={(event) => { const file = event.target.files?.[0]; if (file) void upload(file) }} />
      </label>
      <p className="type-caption text-ink-muted">{t('curriculum.source.uploadHint')}</p>
      <Button disabled={!documentId || busy} onClick={() => void startImport()}>{t('curriculum.actions.analyze')}</Button>
    </Card>
    {notice && <p role="status" className="type-body-sm text-teal-700">{notice}</p>}
    {error && <p role="alert" className="type-body-sm text-error">{error}</p>}
    {current && <Card className="study-panel space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="type-h3">{t('curriculum.review.title')}</h2><span className="type-caption">{t(`curriculum.status.${current.status}`)}</span></div>
      {current.proposals.length === 0 && <p className="type-body-sm text-ink-2">{t('curriculum.review.empty')}</p>}
      {current.proposals.map((proposal) => <ProposalRow key={proposal.proposal_id} proposal={proposal} disabled={busy || current.status === 'confirmed'} onSave={saveProposal} />)}
      {current.proposals.length > 0 && current.status !== 'confirmed' && <Button disabled={busy || current.proposals.some((item) => item.decision === 'pending')} onClick={() => void confirm()}>{t('curriculum.actions.confirm')}</Button>}
    </Card>}
  </div>
}

function ProposalRow({ proposal, disabled, onSave }: { proposal: CurriculumProposal; disabled: boolean; onSave: (proposal: CurriculumProposal) => Promise<void> }) {
  const { t } = useI18n()
  const [name, setName] = useState(proposal.subject_name)
  const [decision, setDecision] = useState(proposal.decision)
  return <article className="space-y-3 rounded-sm border border-border p-4">
    <div className="grid gap-3 md:grid-cols-2">
      <Input label={t('curriculum.review.subject')} value={name} onChange={(event) => setName(event.target.value)} disabled={disabled} />
      <label className="space-y-1 type-body-sm"><span>{t('curriculum.review.decision')}</span><select className="focus-ring min-h-11 rounded-sm border border-border bg-bg-base px-3" value={decision} onChange={(event) => setDecision(event.target.value as CurriculumProposal['decision'])} disabled={disabled}><option value="pending">{t('curriculum.review.pending')}</option><option value="accepted">{t('curriculum.review.accept')}</option><option value="rejected">{t('curriculum.review.reject')}</option></select></label>
    </div>
    {proposal.topics.length > 0 && <p className="type-body-sm text-ink-2">{t('curriculum.review.topics')}: {proposal.topics.map((topic) => topic.name).join(', ')}</p>}
    {proposal.source_fragment && <p className="type-caption text-ink-muted">{proposal.source_fragment}</p>}
    <Button size="sm" variant="secondary" disabled={disabled} onClick={() => void onSave({ ...proposal, subject_name: name, decision })}>{t('curriculum.actions.save')}</Button>
  </article>
}
