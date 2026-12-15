import { useCallback, useState } from 'react'
import Markdown, { defaultUrlTransform } from 'react-markdown'
import { Button, Checkbox, Modal } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../../router/Link'
import { formatDate } from '../storage/format'
import { get, useAction, useResource, write } from './api'
import { Feedback, LoadState } from './Feedback'

type Kind = 'pd_processing' | 'terms_acceptance' | 'ai_provider_processing' | 'cross_border_transfer' | 'public_profile_sharing'
interface Scope { kind: Kind; provider?: 'openrouter' | 'claude' }
interface RecordEntry {
  consent_id: string
  consent_type: Kind
  scope: string | null
  document_version: string
  accepted_at: string
  withdrawn_at: string | null
  is_current: boolean
  revocable: boolean
}
interface Publication { document_type: string; version: string; locale: string; content_markdown: string }
interface Decision extends Scope { title: string; document?: Publication }

const scopes: Scope[] = [
  { kind: 'pd_processing' }, { kind: 'terms_acceptance' }, { kind: 'ai_provider_processing' },
  { kind: 'cross_border_transfer', provider: 'openrouter' },
  { kind: 'cross_border_transfer', provider: 'claude' },
  { kind: 'public_profile_sharing' },
]
const loadHistory = (signal: AbortSignal) => get<{ consents: RecordEntry[] }>('/privacy/consents', signal)

export function Consents() {
  const { t } = useI18n()
  const history = useResource(loadHistory)
  const [decision, setDecision] = useState<Decision>()
  const close = useCallback(() => setDecision(undefined), [])

  if (!history.data) return <LoadState {...history} />
  const entries = history.data.consents
  return <>
    <div className="flex flex-wrap gap-x-5">
      {(['privacy', 'terms'] as const).map((kind) =>
        <Link key={kind} to={'/' + kind} target="_blank" rel="noopener noreferrer"
          className="focus-ring inline-flex min-h-11 items-center text-teal-500 underline">
          {t('auth.legal.' + kind)}
        </Link>)}
    </div>
    {scopes.map(({ kind, provider }) => {
      const records = entries.filter((row) => row.consent_type === kind && (!provider || provider === row.scope))
      if (kind === 'public_profile_sharing' && !records.length) return null
      return <ConsentItem key={kind + provider} kind={kind} provider={provider} records={records} choose={setDecision} />
    })}
    {decision && <DecisionDialog decision={decision} onClose={close} refresh={history.retry} />}
  </>
}

function ConsentItem({ kind, provider, records, choose }: Scope & {
  records: RecordEntry[]
  choose: (decision: Decision) => void
}) {
  const { t, locale } = useI18n()
  const load = useCallback(async (signal: AbortSignal) => {
    if (kind === 'public_profile_sharing') return null
    const type = kind === 'terms_acceptance' ? 'terms' : kind
    const query = new URLSearchParams({ locale })
    if (provider) query.set('scope', provider)
    const result = await get<Publication>('/privacy/documents/' + type + '?' + query, signal)
    if (result.locale !== locale || result.document_type !== type || !result.version?.trim()
        || result.version === 'demo-draft' || !result.content_markdown?.trim()) return null
    return result
  }, [kind, provider, locale])
  const publication = useResource(load)
  const current = records.find((row) => row.is_current && !row.withdrawn_at)
  const active = records.find((row) => !row.withdrawn_at && row.revocable)
  const status = current ? 'current' : records.some((row) => !row.withdrawn_at) ? 'outdated'
    : records.length ? 'revoked' : 'absent'
  const title = t('privacy.' + kind, { provider: provider === 'claude' ? 'Claude' : 'OpenRouter' })
  const version = current?.document_version ?? publication.data?.version
  const canAccept = !current && kind !== 'public_profile_sharing'
  return <section className="space-y-2 border-t border-border pt-4">
    <h3 className="type-h4">{title}</h3>
    <p className="type-body-sm font-medium">
      {t('privacy.' + status)}{version && ' · ' + t('auth.legal.version', { version })}
    </p>
    {(provider || kind === 'ai_provider_processing') && <p className="type-body-sm text-ink-2">
      {t(provider ? 'privacy.borderHint' : 'privacy.aiHint')}
    </p>}
    {records.length > 0 && <details>
      <summary className="focus-ring cursor-pointer py-3 type-body-sm text-teal-500">{t('privacy.history')}</summary>
      <ul className="space-y-2 type-body-sm text-ink-2">
        {records.map((record) => <li key={record.consent_id}>
          {t('privacy.acceptedAt', {
            version: record.document_version, date: formatDate(record.accepted_at, locale),
          })}
          {record.withdrawn_at && ' · ' + t('privacy.revokedAt', { date: formatDate(record.withdrawn_at, locale) })}
        </li>)}
      </ul>
    </details>}
    {canAccept && !publication.data && <p role="status" className="type-body-sm text-ink-muted">
      {t(publication.error || publication.data === null ? 'auth.legal.unavailable' : 'common.states.loading')}
    </p>}
    <div className="flex flex-wrap gap-3">
      {canAccept && publication.data && <Button variant="secondary"
        onClick={() => choose({ kind, provider, title, document: publication.data ?? undefined })}>
        {t('privacy.review')}
      </Button>}
      {active && <Button variant="ghost" onClick={() => choose({ kind, provider, title })}>
        {t('privacy.revoke')}
      </Button>}
    </div>
  </section>
}

function DecisionDialog({ decision, onClose, refresh }: {
  decision: Decision; onClose: () => void; refresh: () => void
}) {
  const { t, locale } = useI18n()
  const [checked, setChecked] = useState(false)
  const action = useAction()
  const { kind, provider, title, document } = decision
  const closing = useCallback(() => { if (!action.busy) onClose() }, [action.busy, onClose])

  if (document && locale !== document.locale) return null
  return <Modal title={title} open onClose={closing}>
    <div className="space-y-4">
      {document ? <>
        <p>{t('auth.legal.version', { version: document.version })}</p>
        <div className="public-legal-prose max-h-64 overflow-auto type-body-sm" tabIndex={0} lang={locale}>
          <Markdown skipHtml disallowedElements={['img']} urlTransform={(url) =>
            /^https:\/\//i.test(url) ? defaultUrlTransform(url) : undefined
          }>{document.content_markdown}</Markdown>
        </div>
        <Checkbox label={t('privacy.explicit')} description={title} checked={checked}
          onChange={(e) => setChecked(e.target.checked)} />
      </> : <p>{t(kind === 'public_profile_sharing' ? 'privacy.sharingHint' :
        provider ? 'privacy.borderHint' : 'privacy.aiHint')}</p>}
      <Feedback {...action} />
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" disabled={action.busy} onClick={closing}>{t('settings.cancel')}</Button>
        <Button variant={document ? 'primary' : 'destructive'} disabled={!!document && !checked}
          loading={action.busy} onClick={() => void action.run(async () => {
            if (document) {
              await write('/privacy/consents', 'POST', {
                consent_type: kind, document_version: document.version, accepted: true, scope: provider,
              })
            } else {
              await write('/privacy/consents/' + kind + (provider ? '?scope=' + provider : ''), 'DELETE')
            }
            onClose()
            refresh()
          })}>{t(document ? 'privacy.accept' : 'privacy.revoke')}</Button>
      </div>
    </div>
  </Modal>
}
