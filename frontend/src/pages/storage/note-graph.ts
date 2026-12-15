export interface GraphData {
  nodes: { id: string; label: string | null; type: string; status: string }[]
  edges: { source_id: string; target_id: string | null; status: string }[]
  truncated: boolean
}

export type Point = { x: number; y: number }

export function layout(data: GraphData) {
  const nodes = data.nodes.flatMap(node => node.status === 'ok' && node.type === 'note' && node.label
    ? [{ id: node.id, label: node.label, neighbors: new Set<string>() }] : [])
  const byId = new Map(nodes.map(node => [node.id, node]))
  const edges: [string, string][] = []
  for (const edge of data.edges) {
    const a = byId.get(edge.source_id)
    const b = edge.target_id && byId.get(edge.target_id)
    if (!a || !b || a === b || edge.status !== 'ok' || a.neighbors.has(b.id)) continue
    a.neighbors.add(b.id)
    b.neighbors.add(a.id)
    edges.push([a.id, b.id])
  }
  nodes.sort((a, b) => b.neighbors.size - a.neighbors.size || a.label.localeCompare(b.label))
  const points: Record<string, Point> = {}
  // Stable starting positions keep the map still when a tab is reopened.
  nodes.forEach(({ id }, i) => {
    const angle = i * 2.4
    points[id] = { x: Math.cos(angle) * Math.sqrt(i), y: Math.sin(angle) * Math.sqrt(i) }
  })
  // Repulsion keeps unrelated notes apart. Springs pull linked notes together.
  for (let step = 0; step < 75; step++) {
    const force = nodes.map(({ id }) => ({ x: -points[id].x * .08, y: -points[id].y * .08 }))
    nodes.forEach((a, i) => {
      for (let j = 0; j < i; j++) {
        const b = nodes[j]
        const dx = points[a.id].x - points[b.id].x
        const dy = points[a.id].y - points[b.id].y
        const k = 1 / Math.max(.02, dx * dx + dy * dy) - (a.neighbors.has(b.id) ? .65 : 0)
        force[i].x += dx * k
        force[i].y += dy * k
        force[j].x -= dx * k
        force[j].y -= dy * k
      }
    })
    nodes.forEach(({ id }, i) => {
      const rate = .16 * (1 - step / 75) / Math.max(1, Math.hypot(force[i].x, force[i].y))
      points[id].x += force[i].x * rate
      points[id].y += force[i].y * rate
    })
  }
  for (const axis of ['x', 'y'] as const) {
    const values = nodes.map(n => points[n.id][axis])
    const min = Math.min(...values)
    const max = Math.max(...values)
    for (const point of Object.values(points)) {
      point[axis] = max - min < .15 ? 50 : 50 + ((point[axis] - min) / (max - min) - .5) * 65
    }
  }
  return { nodes, byId, edges, points }
}
