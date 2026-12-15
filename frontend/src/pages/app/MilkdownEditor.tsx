import { useEffect, useRef, useState, type FormEvent, type MouseEvent as ReactMouseEvent } from 'react'
import { defaultValueCtx, Editor, editorViewCtx, editorViewOptionsCtx, rootCtx, serializerCtx } from '@milkdown/kit/core'
import {
  commonmark,
  createCodeBlockCommand,
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  toggleLinkCommand,
  toggleStrongCommand,
  wrapInBlockquoteCommand,
  wrapInBulletListCommand,
  wrapInHeadingCommand,
  wrapInOrderedListCommand,
} from '@milkdown/kit/preset/commonmark'
import { gfm, toggleStrikethroughCommand } from '@milkdown/kit/preset/gfm'
import { Plugin } from '@milkdown/kit/prose/state'
import { Fragment, Slice } from '@milkdown/kit/prose/model'
import { $prose, callCommand } from '@milkdown/kit/utils'
import { Button, Icon, Input, Modal, type IconName } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { searchNotes, type NoteSearchItem, type ResolvedNoteLink } from './storage-api'
import {
  isAllowedLink,
  sanitizeSuggestionTitle,
  wikiLinkPlugin,
  type WikiContext,
  type WikiResolved,
} from './note-wiki'

const SUGGESTION_DELAY_MS = 250

interface ToolbarAction {
  id: string
  labelKey: string
  icon?: IconName
  text?: string
  run: (editor: Editor) => void
}

const toolbarActions: ToolbarAction[] = [
  {
    id: 'h1',
    labelKey: 'notes.toolbar.h1',
    text: 'H1',
    run: (editor) => editor.action(callCommand(wrapInHeadingCommand.key, 1)),
  },
  {
    id: 'h2',
    labelKey: 'notes.toolbar.h2',
    text: 'H2',
    run: (editor) => editor.action(callCommand(wrapInHeadingCommand.key, 2)),
  },
  {
    id: 'h3',
    labelKey: 'notes.toolbar.h3',
    text: 'H3',
    run: (editor) => editor.action(callCommand(wrapInHeadingCommand.key, 3)),
  },
  {
    id: 'bold',
    labelKey: 'notes.toolbar.bold',
    icon: 'bold',
    run: (editor) => editor.action(callCommand(toggleStrongCommand.key)),
  },
  {
    id: 'italic',
    labelKey: 'notes.toolbar.italic',
    icon: 'italic',
    run: (editor) => editor.action(callCommand(toggleEmphasisCommand.key)),
  },
  {
    id: 'strike',
    labelKey: 'notes.toolbar.strike',
    icon: 'strikethrough',
    run: (editor) => editor.action(callCommand(toggleStrikethroughCommand.key)),
  },
  {
    id: 'code',
    labelKey: 'notes.toolbar.code',
    icon: 'inlineCode',
    run: (editor) => editor.action(callCommand(toggleInlineCodeCommand.key)),
  },
  {
    id: 'code-block',
    labelKey: 'notes.toolbar.codeBlock',
    icon: 'codeBlock',
    run: (editor) => editor.action(callCommand(createCodeBlockCommand.key)),
  },
  {
    id: 'quote',
    labelKey: 'notes.toolbar.quote',
    icon: 'quote',
    run: (editor) => editor.action(callCommand(wrapInBlockquoteCommand.key)),
  },
  {
    id: 'bullet-list',
    labelKey: 'notes.toolbar.bulletList',
    icon: 'list',
    run: (editor) => editor.action(callCommand(wrapInBulletListCommand.key)),
  },
  {
    id: 'ordered-list',
    labelKey: 'notes.toolbar.orderedList',
    icon: 'listOrdered',
    run: (editor) => editor.action(callCommand(wrapInOrderedListCommand.key)),
  },
]

export interface MilkdownEditorProps {
  initialMarkdown: string
  onEdit: (markdown: string) => void
  resolved: Record<string, WikiResolved>
  brokenLabel: string
  onOpenLink: (link: ResolvedNoteLink) => void
}

export function MilkdownEditor({
  initialMarkdown,
  onEdit,
  resolved,
  brokenLabel,
  onOpenLink,
}: MilkdownEditorProps) {
  const { t } = useI18n()
  const root = useRef<HTMLDivElement>(null)
  const instance = useRef<Editor | null>(null)
  const edit = useRef(onEdit)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const initial = useRef(initialMarkdown)
  const resolvedRef = useRef(resolved)
  const brokenLabelRef = useRef(brokenLabel)
  const onOpenRef = useRef(onOpenLink)

  const [context, setContext] = useState<WikiContext | null>(null)
  const [items, setItems] = useState<NoteSearchItem[]>([])
  const [active, setActive] = useState(0)
  const [searching, setSearching] = useState(false)
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkValue, setLinkValue] = useState('https://')
  const [linkError, setLinkError] = useState('')

  const contextRef = useRef<WikiContext | null>(null)
  const itemsRef = useRef<NoteSearchItem[]>([])
  const activeRef = useRef(0)
  const dismissedRef = useRef('')
  const contextHandler = useRef<(next: WikiContext | null) => void>(() => undefined)
  const keyHandler = useRef<(event: KeyboardEvent) => boolean>(() => false)

  useEffect(() => { edit.current = onEdit }, [onEdit])
  useEffect(() => {
    resolvedRef.current = resolved
    brokenLabelRef.current = brokenLabel
    onOpenRef.current = onOpenLink
  }, [resolved, brokenLabel, onOpenLink])
  useEffect(() => { contextRef.current = context }, [context])
  useEffect(() => { itemsRef.current = items }, [items])
  useEffect(() => { activeRef.current = active }, [active])

  useEffect(() => {
    contextHandler.current = handleContext
    keyHandler.current = handleWikiKeyDown
  })

  function insertSuggestion(item: NoteSearchItem) {
    const current = contextRef.current
    const editor = instance.current
    if (!current || !editor) return
    const title = sanitizeSuggestionTitle(item.title)
    if (!title) return
    const syntax = current.targetType === 'document' ? `[[doc:${title}]]` : `[[${title}]]`
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx)
      view.dispatch(view.state.tr.insertText(syntax, current.from, current.to).scrollIntoView())
      view.focus()
    })
    setContext(null)
  }

  function handleContext(next: WikiContext | null) {
    const signature = next ? `${next.from}:${next.query}` : ''
    if (next && dismissedRef.current === signature) {
      setContext(null)
      return
    }
    setContext(next)
  }

  function handleWikiKeyDown(event: KeyboardEvent) {
    const current = contextRef.current
    const options = itemsRef.current
    if (!current) {
      if (event.key === 'Escape' && linkOpen) setLinkOpen(false)
      return false
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      dismissedRef.current = `${current.from}:${current.query}`
      setContext(null)
      return true
    }
    if (!options.length) return false
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((value) => (value + 1) % options.length)
      return true
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((value) => (value - 1 + options.length) % options.length)
      return true
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault()
      const item = options[activeRef.current]
      if (item) insertSuggestion(item)
      return true
    }
    return false
  }

  useEffect(() => {
    const element = root.current
    if (!element) return
    // Separate hosts keep an interrupted asynchronous mount from sharing the new editor's DOM.
    const host = document.createElement('div')
    element.appendChild(host)
    let active = true
    const trackEdits = $prose((ctx) => new Plugin({
      view: () => ({
        update(view, previous) {
          if (active && !view.state.doc.eq(previous.doc)) {
            edit.current(ctx.get(serializerCtx)(view.state.doc))
          }
        },
      }),
    }))
    const wiki = $prose(() => wikiLinkPlugin({
      getResolved: () => resolvedRef.current,
      getBrokenLabel: () => brokenLabelRef.current,
      onContext: (next) => contextHandler.current(next),
      onKeyDown: (event) => keyHandler.current(event),
    }))
    const editor = Editor.make()
      .config((ctx) => {
        ctx.set(rootCtx, host)
        ctx.set(defaultValueCtx, initial.current)
        ctx.update(editorViewOptionsCtx, (options) => ({
          ...options,
          attributes: { role: 'textbox', 'aria-multiline': 'true', class: 'min-h-60 p-4 focus-ring' },
          // Render existing image references without loading their URLs.
          nodeViews: {
            image(node) {
              const dom = document.createElement('span')
              dom.textContent = String(node.attrs.alt ?? '')
              return { dom }
            },
          },
          transformPastedHTML: () => '',
          handlePaste(view, event) {
            if (!event.clipboardData) return false
            const text = event.clipboardData.getData('text/plain')
            if (!text) return true
            const { schema } = view.state
            const paragraphs = text.split(/\r?\n/).map((line) =>
              schema.nodes.paragraph.create(null, line ? schema.text(line) : undefined))
            view.dispatch(view.state.tr.replaceSelection(
              Slice.maxOpen(Fragment.fromArray(paragraphs)),
            ).scrollIntoView())
            return true
          },
          handleDrop: () => true,
          handleDOMEvents: {
            click(_view, event) {
              if (!(event.target instanceof Element) || !event.target.closest('a')) return false
              event.preventDefault()
              return true
            },
          },
        }))
      })
      .use(commonmark)
      .use(gfm)
      .use(trackEdits)
      .use(wiki)
    const mounted = editor.create()
    void mounted.then(() => {
      if (active) {
        instance.current = editor
        setStatus('ready')
      }
    }, () => {
      if (active) setStatus('error')
    })
    return () => {
      active = false
      instance.current = null
      host.remove()
      void mounted.then(() => editor.destroy(), () => editor.destroy()).catch(() => undefined)
    }
  }, [])

  const label = t('notes.editor')
  useEffect(() => {
    if (status === 'ready') {
      instance.current?.action((ctx) => ctx.get(editorViewCtx).dom.setAttribute('aria-label', label))
    }
  }, [status, label])

  useEffect(() => {
    if (status !== 'ready') return
    instance.current?.action((ctx) => {
      const view = ctx.get(editorViewCtx)
      view.dispatch(view.state.tr.setMeta('notes-wiki-refresh', true))
    })
  }, [status, resolved, brokenLabel])

  useEffect(() => {
    if (!context || context.targetType !== 'note') {
      setItems([])
      setActive(0)
      setSearching(false)
      return
    }
    const query = context.query.trim()
    if (!query) {
      setItems([])
      setActive(0)
      setSearching(false)
      return
    }
    const controller = new AbortController()
    setSearching(true)
    const timer = window.setTimeout(() => {
      searchNotes(query, controller.signal).then((result) => {
        if (controller.signal.aborted) return
        const next: NoteSearchItem[] = []
        for (const item of Array.isArray(result.items) ? result.items : []) {
          const title = sanitizeSuggestionTitle(item.title)
          if (!title) continue
          next.push({ ...item, title })
          if (next.length === 6) break
        }
        setItems(next)
        setActive(0)
      }, () => {
        if (!controller.signal.aborted) setItems([])
      }).finally(() => {
        if (!controller.signal.aborted) setSearching(false)
      })
    }, SUGGESTION_DELAY_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [context])

  function run(action: ToolbarAction) {
    const editor = instance.current
    if (!editor) return
    action.run(editor)
    editor.action((ctx) => ctx.get(editorViewCtx).focus())
  }

  function handleEditorClick(event: ReactMouseEvent<HTMLDivElement>) {
    const target = event.target
    if (!(target instanceof Element)) return
    const element = target.closest('[data-wiki-link]')
    const syntax = element?.getAttribute('data-wiki-link')
    if (!syntax) return
    const link = resolvedRef.current[syntax]
    if (!link || link.status !== 'ok' || !link.target_id) return
    event.preventDefault()
    onOpenRef.current({ syntax, ...link })
  }

  function submitLink(event: FormEvent) {
    event.preventDefault()
    const href = linkValue.trim()
    if (!isAllowedLink(href)) {
      setLinkError('notes.errors.scheme')
      return
    }
    setLinkError('')
    setLinkOpen(false)
    window.requestAnimationFrame(() => {
      const editor = instance.current
      if (!editor) return
      editor.action(callCommand(toggleLinkCommand.key, { href }))
      editor.action((ctx) => ctx.get(editorViewCtx).focus())
    })
  }

  return (
    <div className="space-y-2">
      <div role="toolbar" aria-label={t('notes.format')} className="flex flex-wrap items-center gap-1">
        {toolbarActions.map((action) => (
          <Button key={action.id} size="sm" variant="ghost" disabled={status !== 'ready'}
            aria-label={action.text ? `${action.text} — ${t(action.labelKey)}` : t(action.labelKey)}
            title={t(action.labelKey)} onClick={() => run(action)}>
            {action.icon ? <Icon name={action.icon} size={20} /> : action.text}
          </Button>
        ))}
        <Button size="sm" variant="ghost" disabled={status !== 'ready'}
          aria-label={t('notes.toolbar.link')} title={t('notes.toolbar.link')}
          onClick={() => {
            setLinkValue('https://')
            setLinkError('')
            setLinkOpen(true)
          }}>
          <Icon name="link" size={20} />
        </Button>
      </div>

      {status === 'loading' ? <p role="status">{t('common.states.loading')}</p> : null}
      {status === 'error' ? <p role="alert">{t('notes.errors.editor')}</p> : null}
      <div className="note-editor rounded-sm border border-border-subtle bg-surface" ref={root} onClick={handleEditorClick} />

      {context ? (
        <div role="group" className="rounded-sm border border-border-subtle bg-surface p-2" aria-label={t('notes.links.suggest')}>
          <p className="type-caption text-ink-muted">{t('notes.links.suggest')}</p>
          {context.targetType === 'document' ? (
            <p className="type-caption text-ink-muted">{t('notes.links.documentHint')}</p>
          ) : searching ? (
            <p role="status" className="type-caption text-ink-muted">{t('common.states.loading')}</p>
          ) : items.length ? (
            <div role="listbox" aria-label={t('notes.links.suggest')} className="mt-1 space-y-0.5">
              {items.map((item, index) => (
                <button key={item.id} type="button" role="option" tabIndex={-1}
                  aria-selected={index === active}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => insertSuggestion(item)}
                  className={`focus-ring flex w-full flex-col items-start rounded-sm px-2 py-1 text-left type-body-sm ${index === active ? 'bg-teal-100 text-teal-500' : 'text-ink-2'}`}>
                  <span className="truncate">{item.title}</span>
                  {item.snippet ? <span className="line-clamp-1 type-caption text-ink-muted">{item.snippet}</span> : null}
                </button>
              ))}
            </div>
          ) : (
            <p className="type-caption text-ink-muted">{context.query.trim() ? t('notes.links.empty') : t('notes.links.hint')}</p>
          )}
        </div>
      ) : null}

      <Modal open={linkOpen} onClose={() => setLinkOpen(false)} title={t('notes.linkDialog.title')}>
        <form onSubmit={submitLink} className="space-y-4">
          <Input label={t('notes.linkDialog.url')} value={linkValue}
            onChange={(event) => setLinkValue(event.target.value)}
            hint={t('notes.linkDialog.hint')}
            error={linkError ? t(linkError) : undefined}
            autoFocus required />
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="ghost" onClick={() => setLinkOpen(false)}>{t('common.actions.close')}</Button>
            <Button type="submit">{t('notes.linkDialog.apply')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
