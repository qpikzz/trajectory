import { useEffect, useRef, useState } from 'react'
import { defaultValueCtx, Editor, editorViewCtx, editorViewOptionsCtx, rootCtx, serializerCtx } from '@milkdown/kit/core'
import { commonmark, toggleStrongCommand, toggleEmphasisCommand, wrapInBulletListCommand, wrapInHeadingCommand } from '@milkdown/kit/preset/commonmark'
import { Plugin } from '@milkdown/kit/prose/state'
import { Fragment, Slice } from '@milkdown/kit/prose/model'
import { $prose, callCommand } from '@milkdown/kit/utils'
import { Button } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'

export function MilkdownEditor({ initialMarkdown, onEdit }: {
  initialMarkdown: string
  onEdit: (markdown: string) => void
}) {
  const { t } = useI18n()
  const root = useRef<HTMLDivElement>(null)
  const instance = useRef<Editor | null>(null)
  const edit = useRef(onEdit)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const initial = useRef(initialMarkdown)

  useEffect(() => { edit.current = onEdit }, [onEdit])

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
      .use(trackEdits)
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

  function format(command: (editor: Editor) => void) {
    const editor = instance.current
    if (!editor) return
    command(editor)
    editor.action((ctx) => ctx.get(editorViewCtx).focus())
  }

  return (
    <div className="space-y-2">
      <div role="group" aria-label={t('notes.format')} className="flex flex-wrap gap-2">
        <Button size="sm" variant="ghost" disabled={status !== 'ready'}
          onClick={() => format((editor) => editor.action(callCommand(wrapInHeadingCommand.key, 2)))}>{t('notes.heading')}</Button>
        <Button size="sm" variant="ghost" disabled={status !== 'ready'}
          onClick={() => format((editor) => editor.action(callCommand(toggleStrongCommand.key)))}>{t('notes.bold')}</Button>
        <Button size="sm" variant="ghost" disabled={status !== 'ready'}
          onClick={() => format((editor) => editor.action(callCommand(toggleEmphasisCommand.key)))}>{t('notes.italic')}</Button>
        <Button size="sm" variant="ghost" disabled={status !== 'ready'}
          onClick={() => format((editor) => editor.action(callCommand(wrapInBulletListCommand.key)))}>{t('notes.list')}</Button>
      </div>
      {status === 'loading' ? <p role="status">{t('common.states.loading')}</p> : null}
      {status === 'error' ? <p role="alert">{t('notes.errors.editor')}</p> : null}
      <div className="note-editor rounded-sm border border-border-subtle bg-surface" ref={root} />
    </div>
  )
}
