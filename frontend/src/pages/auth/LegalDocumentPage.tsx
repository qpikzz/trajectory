import { useEffect, useState } from 'react'
import Markdown, { defaultUrlTransform } from 'react-markdown'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../../router/Link'
import { useRouter } from '../../router/useRouter'
import { AuthPageLayout } from './AuthPageLayout'
import { getLegalDocument, type LegalDocument, type LegalDocumentType } from './legalDocuments'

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
  const document = result?.document

  useEffect(() => {
    const request = new AbortController()
    void getLegalDocument(documentType, locale, request.signal, version).then(
      (loaded) => {
        if (!request.signal.aborted) setState({ key, document: loaded, failed: false })
      },
      () => {
        if (!request.signal.aborted) setState({ key, document: null, failed: true })
      },
    )
    return () => request.abort()
  }, [documentType, locale, key, version])

  const effective = document?.effective_at ? new Date(document.effective_at) : null

  return (
    <AuthPageLayout title={t(titleKeys[documentType])} wide>
      {document ? (
        <article lang={document.locale}>
          <div className="mb-6 flex flex-wrap gap-3 border-b border-border-subtle pb-4 type-body-sm text-ink-muted">
            <span>{t('auth.legal.version', { version: document.version })}</span>
            {effective && !Number.isNaN(effective.getTime()) ? (
              <time dateTime={document.effective_at}>
                {new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(effective)}
              </time>
            ) : null}
          </div>
          <div className="wrap-break-word type-body [&_a]:text-teal-500 [&_a]:underline [&_h1]:mb-3 [&_h1]:mt-6 [&_h1]:font-semibold [&_h2]:mb-2 [&_h2]:mt-5 [&_h2]:font-semibold [&_h3]:mt-4 [&_h3]:font-semibold [&_li]:mb-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:mb-4 [&_ul]:list-disc [&_ul]:pl-5">
            <Markdown skipHtml disallowedElements={['img']} urlTransform={safeDocumentUrl}>
              {document.content_markdown}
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
