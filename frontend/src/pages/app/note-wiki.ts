import type { EditorView } from '@milkdown/kit/prose/view'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { Plugin } from '@milkdown/kit/prose/state'
import type { NoteTargetType } from './storage-api'

const WIKI_SOURCE = '\\[\\[(doc:)?([^[\\]\\n]{1,255})\\]\\]'

export interface WikiReference {
  syntax: string
  query: string
  targetType: NoteTargetType
}

export interface WikiContext {
  from: number
  to: number
  query: string
  targetType: NoteTargetType
}

export interface WikiResolved {
  target_id: string | null
  target_type: NoteTargetType
  status: 'ok' | 'broken'
}

export function extractWikiReferences(markdown: string): WikiReference[] {
  const pattern = new RegExp(WIKI_SOURCE, 'g')
  const references: WikiReference[] = []
  const seen = new Set<string>()
  for (const match of markdown.matchAll(pattern)) {
    const syntax = match[0]
    if (seen.has(syntax)) continue
    const query = match[2].replace(/\s+/g, ' ').trim()
    if (!query) continue
    seen.add(syntax)
    references.push({
      syntax,
      query,
      targetType: match[1] ? 'document' : 'note',
    })
  }
  return references
}

export function wikiContext(textBeforeCaret: string): { start: number; query: string; targetType: NoteTargetType } | null {
  const match = /\[\[(doc:)?([^[\]\n]*)$/.exec(textBeforeCaret)
  if (!match) return null
  return {
    start: match.index,
    query: match[2],
    targetType: match[1] ? 'document' : 'note',
  }
}

export function readWikiContext(view: EditorView): WikiContext | null {
  const { selection } = view.state
  if (!selection.empty) return null
  const { $from } = selection
  if (!$from.parent.isTextblock) return null
  const before = $from.parent.textBetween(0, $from.parentOffset, '\n', '\n')
  const context = wikiContext(before)
  if (!context) return null
  return {
    from: $from.start() + context.start,
    to: selection.from,
    query: context.query,
    targetType: context.targetType,
  }
}

export function sanitizeSuggestionTitle(title: string): string | null {
  const normalized = title.replace(/\s+/g, ' ').trim()
  if (!normalized || /[[\]\n]/.test(normalized) || normalized.startsWith('doc:')) return null
  return normalized
}

const STORAGE_LINK = /^storage:\/\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

export function isAllowedLink(raw: string): boolean {
  const href = raw.trim()
  if (!href) return false
  if (href.startsWith('#')) return true
  if (href.startsWith('/api/v1/storage/')) return true
  if (STORAGE_LINK.test(href)) return true
  return /^https:\/\/[^\s]+$/i.test(href) || /^mailto:[^\s]+$/i.test(href)
}

export interface WikiPluginOptions {
  getResolved: () => Record<string, WikiResolved>
  getBrokenLabel: () => string
  onContext: (context: WikiContext | null) => void
  onKeyDown: (event: KeyboardEvent) => boolean
}

function brokenMark(label: string) {
  const mark = document.createElement('span')
  mark.className = 'wiki-link-broken-mark'
  mark.setAttribute('contenteditable', 'false')
  mark.setAttribute('aria-hidden', 'true')
  mark.title = label
  mark.textContent = '!'
  return mark
}

export function wikiLinkPlugin(options: WikiPluginOptions) {
  return new Plugin({
    props: {
      decorations(state) {
        const resolved = options.getResolved()
        const brokenLabel = options.getBrokenLabel()
        const decorations: Decoration[] = []
        state.doc.descendants((node, position) => {
          if (!node.isText || !node.text) return
          const pattern = new RegExp(WIKI_SOURCE, 'g')
          for (const match of node.text.matchAll(pattern)) {
            const syntax = match[0]
            const status = resolved[syntax]?.status
            const from = position + (match.index ?? 0)
            const to = from + syntax.length
            decorations.push(Decoration.inline(from, to, {
              class: status === 'ok' ? 'wiki-link' : status === 'broken' ? 'wiki-link wiki-link-broken' : undefined,
              'data-wiki-link': syntax,
              'data-wiki-status': status ?? 'unresolved',
              title: status === 'broken' ? brokenLabel : undefined,
            }))
            if (status === 'broken') {
              decorations.push(Decoration.widget(to, () => brokenMark(brokenLabel), { side: 1 }))
            }
          }
        })
        return DecorationSet.create(state.doc, decorations)
      },
      handleKeyDown(_view, event) {
        return options.onKeyDown(event)
      },
    },
    view() {
      return {
        update(view) {
          options.onContext(readWikiContext(view))
        },
      }
    },
  })
}
