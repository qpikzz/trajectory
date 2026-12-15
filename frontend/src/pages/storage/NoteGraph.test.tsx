import { fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithProviders } from '../../test/render'
import { NoteGraph } from './NoteGraph'
import { layout } from './note-graph'

const data = {
  nodes: ['First', 'Second', 'Standalone', 'Deleted', 'PDF'].map((label, index) => ({
    id: String(index), label, type: index === 4 ? 'document' : 'note', status: index === 3 ? 'broken' : 'ok',
  })),
  edges: [['0','1'], ['1','0'], ['1','3'], ['1','4'], ['2',null]].map(([source, target]) => ({
    source_id: source!, target_id: target, status: target ? 'ok' : 'broken',
  })),
  truncated: false,
}

afterEach(() => vi.unstubAllGlobals())

it('keeps standalone notes and merges reciprocal links without exposing deleted nodes', () => {
  const graph = layout(data)
  expect(graph.nodes).toHaveLength(3)
  expect(graph.edges).toEqual([['0', '1']])
  expect(graph.byId.get('2')?.neighbors.size).toBe(0)
  expect(layout(data).points).toEqual(graph.points)
})

it('opens a note from a node and resets the zoom', async () => {
  const open = vi.fn(() => true)
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(data)))
  renderWithProviders(<NoteGraph open={open} />, { locale: 'en' })
  fireEvent.click(await screen.findByRole('button', { name: 'Zoom in' }))
  fireEvent.click(screen.getByText('125%'))
  expect(screen.getByText('100%')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'First' }))
  expect(open).toHaveBeenCalledWith('/notes/0')
})
