import { useEffect, useState } from 'react'
import Markdown, { defaultUrlTransform } from 'react-markdown'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../../router/Link'
import { useRouter } from '../../router/useRouter'
import { AuthPageLayout } from './AuthPageLayout'
import { getLegalDocument, type LegalDocument, type LegalDocumentType } from './legalDocuments'

// Read-only originals from DOC-11-04-001. Never pass drafts to the consent flow.
import terms from './drafts/terms.md?raw'
import privacy_policy from './drafts/privacy_policy.md?raw'
import pd_processing from './drafts/pd_processing.md?raw'
import ai_provider_processing from './drafts/ai_provider_processing.md?raw'

const drafts = { terms, privacy_policy, pd_processing, ai_provider_processing }

type DocumentState = {
  key: string
  document: LegalDocument | null
  failed: boolean
}

const titleKeys: Record<LegalDocumentType, string> = {
  privacy_policy: 'auth.legal.privacy',
  pd_processing: 'auth.legal.processing',
  ai_provider_processing: 'auth.legal.aiProcessing',
  terms: 'auth.legal.terms',
}

function safeDocumentUrl(url: string) {
  const safe = defaultUrlTransform(url)
  if (safe.startsWith('#') || /^\/(?![/\\])/.test(safe) || /^(https:\/\/|mailto:)/i.test(safe)) return safe
  return undefined
}

export default function LegalDocumentPage({ kind }: { kind: 'privacy_policy' | 'terms' }) {
  const { locale, t } = useI18n()
  const { location } = useRouter()
  const query = new URLSearchParams(location.search)
  const requestedType = query.get('document')
  const documentType = kind === 'privacy_policy'
    && (requestedType === 'pd_processing' || requestedType === 'ai_provider_processing')
    ? requestedType : kind
  const version = query.get('version') || undefined
  const key = [documentType, locale, version].join(':')
  const [state, setState] = useState<DocumentState>()
  const result = state?.key === key ? state : undefined
  const draft = result && !result.failed && !result.document && !version
    ? drafts[documentType] : null
  const document = result?.document

  useEffect(() => {
    const request = new AbortController()
    void getLegalDocument(documentType, locale, request.signal, version).then(
      async (local) => {
        const loaded = local ?? (locale !== 'ru' && !request.signal.aborted
          ? await getLegalDocument(documentType, 'ru', request.signal, version) : null)
        if (!request.signal.aborted) setState({ key, document: loaded, failed: false })
      },
    ).catch(() => {
      if (!request.signal.aborted) setState({ key, document: null, failed: true })
    })
    return () => request.abort()
  }, [documentType, locale, key, version])

  const effective = document?.effective_at ? new Date(document.effective_at) : null

  return (
    <AuthPageLayout title={t(titleKeys[documentType])} wide>
      {document || draft ? (
        <article className="public-legal-document" lang={document?.locale ?? 'ru'}>
          <div className="public-legal-meta type-body-sm">
            <span>{document ? t('auth.legal.version', { version: document.version }) : t('auth.legal.draft')}</span>
            {effective && !Number.isNaN(effective.getTime()) ? (
              <time dateTime={document?.effective_at}>
                {new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(effective)}
              </time>
            ) : null}
          </div>
          <div className="public-legal-prose type-body">
            <Markdown skipHtml disallowedElements={['img']} urlTransform={safeDocumentUrl}>
              {document?.content_markdown ?? draft?.replace(/^# .+\n/, '')}
            </Markdown>
          </div>
        </article>
      ) : (
        <p role="status" className="type-body text-ink-2">
          {t(!result ? 'common.states.loading' : result.failed ? 'auth.error.unavailable' : 'auth.legal.unavailable')}
        </p>
      )}
      <Link to="/login" className="mt-4 inline-flex min-h-11 items-center rounded-sm type-body-sm text-teal-500 underline focus-ring">
        {t('auth.register.goToLogin')}
      </Link>
    </AuthPageLayout>
  )
}
