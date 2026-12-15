import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Button, Icon } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { apiRequest, readJson } from '../../lib/api'
import { notePath } from '../app/note-path'
import { layout, type GraphData, type Point } from './note-graph'
import './note-graph.css'

type Open = (path: string) => boolean
const origin = { x: 0, y: 0 }

function MapView({ data, open }: { data: GraphData; open: Open }) {
  const { t } = useI18n()
  const { nodes, byId, edges, points } = useMemo(() => layout(data), [data])
  const [offsets, setOffsets] = useState<Record<string, Point>>({})
  const [pan, setPan] = useState(origin)
  const [zoom, setZoom] = useState(1)
  const [active, setActive] = useState('')
  const [query, setQuery] = useState('')
  const drag = useRef<{ id: string; start: Point; base: Point; pointer: number; moved: boolean } | null>(null)
  const moved = useRef(false)
  const focus = byId.get(active)
  const filter = query.trim().toLowerCase()
  const matches = nodes.filter(node => node.label.toLowerCase().includes(filter))
  function position(id: string) {
    const point = offsets[id] ?? points[id]
    return { x: 50 + pan.x + (point.x - 50) * zoom, y: 50 + pan.y + (point.y - 50) * zoom }
  }
  function begin(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return
    const target = (event.target as Element).closest('button')
    const id = target?.dataset.node ?? ''
    moved.current = false
    drag.current = { id, pointer: event.pointerId, moved: false, start: { x:event.clientX, y:event.clientY },
      base: id ? offsets[id] ?? points[id] : pan }
    const capture = target ?? event.currentTarget
    capture.setPointerCapture(event.pointerId)
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current
    if (!state || state.pointer !== event.pointerId) return
    const dx = event.clientX - state.start.x
    const dy = event.clientY - state.start.y
    if (!state.moved && Math.hypot(dx, dy) < 5) return
    state.moved = moved.current = true
    const scale = state.id ? zoom : 1
    const next = { x: state.base.x + dx * 100 / event.currentTarget.clientWidth / scale,
      y: state.base.y + dy * 100 / event.currentTarget.clientHeight / scale }
    if (state.id) setOffsets(old => ({ ...old, [state.id]: next }))
    else setPan(next)
  }
  function reset() {
    setPan(origin)
    setZoom(1)
    setOffsets({})
    setQuery('')
  }
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="type-h3 flex items-center gap-2"><Icon name="graph" />{t('notes.graph.title')}</h2>
      <div className="flex flex-wrap items-center gap-1">
        <Button size="sm" variant="ghost" aria-label={t('notes.graph.out')} disabled={zoom <= .5} onClick={() => setZoom(zoom - .25)}>−</Button>
        <Button size="sm" variant="secondary" aria-label={t('notes.graph.reset')} onClick={reset}>{Math.round(zoom * 100)}%</Button>
        <Button size="sm" variant="ghost" aria-label={t('notes.graph.in')} disabled={zoom >= 4} onClick={() => setZoom(zoom + .25)}>+</Button>
      </div>
    </div>
    <p className="type-body-sm text-ink-2">{t('notes.graph.hint')}</p>
    {nodes.length > 0 && <>
      <div className="note-map" onPointerDown={begin} onPointerMove={move}
        onLostPointerCapture={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}>
        <svg aria-hidden="true" width="100%" height="100%">
          {edges.map(([a,b]) => {
            const start = position(a)
            const end = position(b)
            return <line key={a + b} x1={start.x + '%'} y1={start.y + '%'} x2={end.x + '%'} y2={end.y + '%'}
              data-active={active === a || active === b} />
          })}
        </svg>
        {nodes.map(node => {
          const point = position(node.id)
          const relevant = !focus || active === node.id || focus.neighbors.has(node.id)
          return <button key={node.id} type="button" className="focus-ring" data-node={node.id}
            style={{ left: point.x + '%', top: point.y + '%' }}
            data-dim={!relevant || !node.label.toLowerCase().includes(filter)} data-active={active === node.id}
            onMouseEnter={() => setActive(node.id)} onMouseLeave={() => setActive('')}
            onFocus={() => setActive(node.id)} onBlur={() => setActive('')}
            onClick={event => { if (!moved.current || event.detail === 0) open(notePath(node.id)) }}
            title={node.label} aria-label={node.label}>
            <span style={{ width: Math.min(32, 13 + node.neighbors.size * 3) }} />
            <b data-hide={nodes.length > 18 * zoom && !focus && !query}>{node.label}</b>
          </button>
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 type-body-sm">
        <p>{t('notes.graph.count', { nodes: nodes.length, edges: edges.length })}</p>
        <input type="search" className="focus-ring min-h-11 max-w-full rounded-md border border-border-subtle px-3"
          placeholder={t('notes.graph.search')} aria-label={t('notes.graph.search')} value={query} onChange={event => setQuery(event.target.value)} />
      </div>
      {query.trim() && <div className="flex max-h-40 flex-wrap gap-2 overflow-auto">
        {matches.length ? matches.map(node => <Button key={node.id} size="sm" variant="ghost"
          onClick={() => open(notePath(node.id))}>{node.label}</Button>) : t('notes.graph.none')}
      </div>}
    </>}
    {data.truncated && <p className="type-caption">{t('notes.graph.limit')}</p>}
  </>
}

export function NoteGraph({ open }: { open: Open }) {
  const { t } = useI18n()
  const [data, setData] = useState<GraphData | null>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    void apiRequest('/stats/note-graph', { signal: controller.signal }).then(readJson<GraphData>).then(
      result => { if (!controller.signal.aborted) setData(result) },
      () => { if (!controller.signal.aborted) setData(null) },
    )
    return () => controller.abort()
  }, [attempt])
  return <section className="space-y-3 rounded-lg border border-border-subtle bg-surface p-4 text-ink">
    {data ? <MapView data={data} open={open} /> : data === null ?
      <div role="alert">{t('notes.graph.error')} <Button size="sm" onClick={() => retry(n => n + 1)}>{t('storage.retry')}</Button></div>
      : <p role="status">{t('common.states.loading')}</p>}
  </section>
}
