import { describe, expect, it } from 'vitest'
import {
  extractWikiReferences,
  isAllowedLink,
  sanitizeSuggestionTitle,
  wikiContext,
} from './note-wiki'

describe('note wiki links', () => {
  it('extracts unique note and document references', () => {
    expect(extractWikiReferences('See [[  Lecture   notes ]] and [[doc:Report.pdf]], again [[Lecture notes]].'))
      .toEqual([
        { syntax: '[[  Lecture   notes ]]', query: 'Lecture notes', targetType: 'note' },
        { syntax: '[[doc:Report.pdf]]', query: 'Report.pdf', targetType: 'document' },
        { syntax: '[[Lecture notes]]', query: 'Lecture notes', targetType: 'note' },
      ])
  })

  it('ignores malformed references and empty titles', () => {
    expect(extractWikiReferences('[[ ]] [not a link] [[unfinished')).toEqual([])
  })

  it('detects an open wiki reference at the caret', () => {
    expect(wikiContext('Text [[Lec')).toEqual({ start: 5, query: 'Lec', targetType: 'note' })
    expect(wikiContext('Text [[doc:Rep')).toEqual({ start: 5, query: 'Rep', targetType: 'document' })
    expect(wikiContext('Text [[Done]]')).toBeNull()
    expect(wikiContext('No link')).toBeNull()
  })

  it('only allows safe link schemes', () => {
    expect(isAllowedLink('https://example.org/notes')).toBe(true)
    expect(isAllowedLink('mailto:student@example.org')).toBe(true)
    expect(isAllowedLink('#section')).toBe(true)
    expect(isAllowedLink('/api/v1/storage/documents/1/download')).toBe(true)
    expect(isAllowedLink('storage://580f175d-200b-4eff-a3c1-a6d87fc19e90')).toBe(true)
    expect(isAllowedLink('http://example.org')).toBe(false)
    expect(isAllowedLink('javascript:alert(1)')).toBe(false)
    expect(isAllowedLink('data:text/html;base64,PHNjcmlwdD4=')).toBe(false)
    expect(isAllowedLink('/notes/local-path')).toBe(false)
    expect(isAllowedLink('file:///etc/passwd')).toBe(false)
  })

  it('rejects titles that cannot be represented as wiki syntax', () => {
    expect(sanitizeSuggestionTitle('  Lecture   notes ')).toBe('Lecture notes')
    expect(sanitizeSuggestionTitle('Doc [draft]')).toBeNull()
    expect(sanitizeSuggestionTitle('doc:Report')).toBeNull()
    expect(sanitizeSuggestionTitle('   ')).toBeNull()
  })
})
