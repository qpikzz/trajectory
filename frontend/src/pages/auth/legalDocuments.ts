import type { Locale } from '../../i18n/catalog'
import { ApiError, apiRequest, readJson } from '../../lib/api'

export type LegalDocumentType = 'privacy_policy' | 'terms'

export interface LegalDocument {
  document_type: LegalDocumentType
  version: string
  locale: Locale
  effective_at?: string
  content_markdown: string
}

export async function getLegalDocument(
  kind: LegalDocumentType,
  locale: Locale,
  signal?: AbortSignal,
  version?: string,
): Promise<LegalDocument | null> {
  const query = new URLSearchParams({ locale })
  if (version) query.set('version', version)
  try {
    const response = await apiRequest('/privacy/documents/' + kind + '?' + query, { signal })
    const document = await readJson<LegalDocument>(response)
    if (
      document.document_type !== kind || document.locale !== locale
      || typeof document.version !== 'string' || !document.version.trim()
      || document.version === 'demo-draft' || (version && document.version !== version)
      || typeof document.content_markdown !== 'string' || !document.content_markdown.trim()
    ) {
      throw new ApiError(200, 'INVALID_RESPONSE')
    }
    return document
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null
    throw error
  }
}
