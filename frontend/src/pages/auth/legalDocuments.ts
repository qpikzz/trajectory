import type { Locale } from '../../i18n/catalog'
import { ApiError, apiRequest, readJson } from '../../lib/api'

export type LegalDocumentType = 'privacy_policy' | 'pd_processing' | 'ai_provider_processing' | 'terms'

export interface LegalDocument {
  document_type: LegalDocumentType
  version: string
  locale: Locale
  effective_at?: string
  content_markdown: string
}

const bundledVersion = 'v0.1'
const bundledDocuments = import.meta.glob<string>('./documents/*/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
})

export async function getLegalDocument(
  kind: LegalDocumentType,
  locale: Locale,
  signal?: AbortSignal,
  version?: string,
): Promise<LegalDocument | null> {
  const localVersion = version ?? bundledVersion
  const localBody = bundledDocuments['./documents/' + locale + '/' + kind + '.' + localVersion + '.md']

  const query = new URLSearchParams({ locale })
  if (version) query.set('version', version)
  try {
    const response = await apiRequest('/privacy/documents/' + kind + '?' + query, { signal })
    const document = await readJson<LegalDocument>(response)
    if (
      document.document_type !== kind || document.locale !== locale
      || typeof document.version !== 'string' || !document.version.trim()
      || (version && document.version !== version)
      || typeof document.content_markdown !== 'string' || !document.content_markdown.trim()
    ) {
      throw new ApiError(200, 'INVALID_RESPONSE')
    }
    return document
  } catch (error) {
    if (!signal?.aborted && localBody?.trim()
      && (!(error instanceof ApiError) || error.status === 404 || error.status >= 500)) {
      return { document_type: kind, locale, version: localVersion, content_markdown: localBody }
    }
    if (error instanceof ApiError && error.status === 404) return null
    throw error
  }
}

export function legalDocumentPath(kind: LegalDocumentType, version?: string) {
  const query = new URLSearchParams()
  if (kind === 'pd_processing' || kind === 'ai_provider_processing') query.set('document', kind)
  if (version) query.set('version', version)
  return (kind === 'terms' ? '/terms' : '/privacy') + (query.size ? '?' + query : '')
}
