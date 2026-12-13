import { getNoteTitle } from '../../../features/notes/noteSelectors.js'
import { findLinkedNote, getWikiTargets } from '../../../features/notes/wikiLinks.js'
import { collectGrammarTopics } from '../../../features/notes/grammarTopics.js'

export const graphScale = { min: 0.12, max: 2.5 }

export function createGraphModel(notes, canvasDocuments, canvases, t, automaticTopics = false) {
  const noteIds = new Set(notes.map(note => note.id))
  const topics = automaticTopics ? collectGrammarTopics(notes) : []
  const nodes = [
    ...notes.map(note => ({ id: note.id, label: getNoteTitle(note, t), kind: 'note' })),
    ...topics.map(topic => ({ id: topic.id, label: t(topic.label), kind: 'topic', color: topic.color })),
    ...canvasDocuments.map(canvas => ({
      id: canvas.id,
      label: canvas.name || t('pages.notes.canvasDocument'),
      kind: 'canvas'
    }))
  ]
  const documentIds = new Set(nodes.map(node => node.id))
  const edgeMap = new Map()
  const addEdge = (left, right) => {
    if (!left || !right || left === right || !documentIds.has(left) || !documentIds.has(right)) return
    const [from, to] = [left, right].sort((a, b) => a.localeCompare(b))
    edgeMap.set(`${from}\u0000${to}`, { id: `${from}\u0000${to}`, from, to })
  }

  for (const topic of topics) {
    for (const note of topic.examples) addEdge(topic.id, note.id)
  }

  for (const note of notes) {
    for (const target of getWikiTargets(note.text ?? '')) {
      addEdge(note.id, findLinkedNote(target, notes)?.id)
    }
  }

  for (const document of canvasDocuments) {
    const canvas = canvases[document.id]
    if (!canvas) continue
    const canvasNoteIds = new Map()
    for (const node of canvas.nodes ?? []) {
      if (node.type !== 'note' || !noteIds.has(node.noteId)) continue
      canvasNoteIds.set(node.id, node.noteId)
      addEdge(document.id, node.noteId)
    }
    for (const edge of canvas.edges ?? []) {
      addEdge(canvasNoteIds.get(edge.from), canvasNoteIds.get(edge.to))
    }
  }

  return { nodes, edges: [...edgeMap.values()] }
}

function collisionRadius(point) {
  return 6 + Math.min(2, Math.sqrt(point.degree ?? 0))
}

function collisionAngle(leftId, rightId) {
  let hash = 2166136261
  for (const character of `${leftId}\u0000${rightId}`) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
  }
  return (hash >>> 0) / 4294967296 * Math.PI * 2
}

export function resolveGraphCollisions(points, pinnedNodeId = null, iterations = 8) {
  if (points.length < 2) return points.map(point => ({ ...point }))

  const resolved = points.map(point => ({ ...point }))
  const cellSize = 32
  const gap = 12

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    let changed = false
    const buckets = new Map()
    const cellFor = point => ({ x: Math.floor(point.x / cellSize), y: Math.floor(point.y / cellSize) })
    resolved.forEach((point, index) => {
      const cell = cellFor(point)
      const key = `${cell.x}:${cell.y}`
      const bucket = buckets.get(key) ?? []
      bucket.push(index)
      buckets.set(key, bucket)
    })

    for (let leftIndex = 0; leftIndex < resolved.length; leftIndex += 1) {
      const left = resolved[leftIndex]
      const cell = cellFor(left)
      for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
        for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
          const bucket = buckets.get(`${cell.x + offsetX}:${cell.y + offsetY}`)
          if (!bucket) continue

          for (const rightIndex of bucket) {
            if (rightIndex <= leftIndex) continue
            const right = resolved[rightIndex]
            let dx = right.x - left.x
            let dy = right.y - left.y
            let distance = Math.hypot(dx, dy)
            const minDistance = collisionRadius(left) + collisionRadius(right) + gap
            if (distance >= minDistance) continue
            changed = true
            if (distance < 0.001) {
              const angle = collisionAngle(left.id, right.id)
              dx = Math.cos(angle)
              dy = Math.sin(angle)
              distance = 1
            }

            const correction = (minDistance - distance) * 0.82
            const moveX = dx / distance * correction
            const moveY = dy / distance * correction
            if (left.id === pinnedNodeId) {
              right.x += moveX
              right.y += moveY
            } else if (right.id === pinnedNodeId) {
              left.x -= moveX
              left.y -= moveY
            } else {
              left.x -= moveX * 0.5
              left.y -= moveY * 0.5
              right.x += moveX * 0.5
              right.y += moveY * 0.5
            }
          }
        }
      }
    }
    if (!changed) break
  }

  return resolved
}

// The same forces settle the initial layout and respond to pointer movement.
export const defaultGraphForces = { charge: 90, center: 0.009, linkDistance: 110, linkStrength: 0.018 }
const damping = 0.82

export function createGraphSprings(points, edges, settings = defaultGraphForces) {
  const ids = new Set(points.map(point => point.id))
  return edges.filter(edge => ids.has(edge.from) && ids.has(edge.to)).map(edge => ({
    from: edge.from, to: edge.to,
    distance: settings.linkDistance,
    strength: settings.linkStrength
  }))
}

export function stepGraphPhysics(points, velocities, pinnedNodeId = null, frameScale = 1, links = [], centerTarget = { x: 0, y: 0 }, settings = defaultGraphForces) {
  const dt = Math.max(0.25, Math.min(2, frameScale))
  const center = centerTarget ?? { x: 0, y: 0 }
  const forces = points.map(point => ({
    x: (center.x - point.x) * settings.center,
    y: (center.y - point.y) * settings.center
  }))
  const indexes = new Map(points.map((point, index) => [point.id, index]))
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      let dx = points[j].x - points[i].x
      let dy = points[j].y - points[i].y
      let distance = Math.hypot(dx, dy)
      if (distance < 0.001) {
        const angle = collisionAngle(points[i].id, points[j].id)
        dx = Math.cos(angle)
        dy = Math.sin(angle)
        distance = 1
      }
      const force = settings.charge / Math.max(distance, 24)
      const fx = dx / distance * force
      const fy = dy / distance * force
      forces[i].x -= fx
      forces[i].y -= fy
      forces[j].x += fx
      forces[j].y += fy
    }
  }
  for (const link of links) {
    const i = indexes.get(link.from)
    const j = indexes.get(link.to)
    if (i == null || j == null) continue
    const dx = points[j].x - points[i].x
    const dy = points[j].y - points[i].y
    const distance = Math.max(0.001, Math.hypot(dx, dy))
    const force = (distance - link.distance) * link.strength
    const fx = dx / distance * force
    const fy = dy / distance * force
    forces[i].x += fx
    forces[i].y += fy
    forces[j].x -= fx
    forces[j].y -= fy
  }
  const nextVelocities = new Map()
  const frameDamping = Math.pow(damping, dt)
  const moved = points.map((point, index) => {
    if (point.id === pinnedNodeId) {
      nextVelocities.set(point.id, { x: 0, y: 0 })
      return { ...point }
    }
    const previous = velocities.get(point.id) ?? { x: 0, y: 0 }
    let vx = (previous.x + forces[index].x * dt) * frameDamping
    let vy = (previous.y + forces[index].y * dt) * frameDamping
    const speed = Math.hypot(vx, vy)
    if (speed > 8) { vx *= 8 / speed; vy *= 8 / speed }
    nextVelocities.set(point.id, { x: vx, y: vy })
    return { ...point, x: point.x + vx * dt, y: point.y + vy * dt }
  })
  const separated = resolveGraphCollisions(moved, pinnedNodeId, 4)
  let maxSpeed = 0
  separated.forEach((point, index) => {
    if (point.id === pinnedNodeId) return
    maxSpeed = Math.max(maxSpeed, Math.hypot(point.x - points[index].x, point.y - points[index].y) / dt)
  })
  return { points: separated, velocities: nextVelocities, maxSpeed }
}

export function layoutGraph(nodes, edges, settings = defaultGraphForces) {
  const goldenAngle = Math.PI * (3 - Math.sqrt(5))
  let points = nodes.map((node, index) => ({
    id: node.id,
    x: nodes.length === 1 ? 0 : Math.cos(index * goldenAngle) * 55 * Math.sqrt(index + 0.5),
    y: nodes.length === 1 ? 0 : Math.sin(index * goldenAngle) * 55 * Math.sqrt(index + 0.5),
    degree: 0
  }))
  const byId = new Map(points.map(point => [point.id, point]))
  for (const edge of edges) {
    if (!byId.has(edge.from) || !byId.has(edge.to)) continue
    byId.get(edge.from).degree += 1
    byId.get(edge.to).degree += 1
  }
  const links = createGraphSprings(points, edges, settings)
  let velocities = new Map()
  for (let iteration = 0; iteration < 600; iteration += 1) {
    const result = stepGraphPhysics(points, velocities, null, 1, links, undefined, settings)
    points = result.points
    velocities = result.velocities
    if (iteration > 60 && result.maxSpeed < 0.025) break
  }
  return points
}

export function fitGraphViewport(points, width, height, labelWidths = new Map()) {
  if (!points.length) return { x: 0, y: 0, scale: 1 }
  const widthFor = point => labelWidths.get(point.id) ?? point.labelWidth ?? 0
  const left = Math.min(...points.map(point => point.x - widthFor(point) / 2))
  const right = Math.max(...points.map(point => point.x + widthFor(point) / 2))
  const top = Math.min(...points.map(point => point.y - 10))
  const bottom = Math.max(...points.map(point => point.y + 40))
  const graphWidth = Math.max(right - left, 100)
  const graphHeight = Math.max(bottom - top, 100)
  const scale = Math.max(graphScale.min, Math.min(
    1.15,
    Math.min((width - 96) / graphWidth, (height - 96) / graphHeight)
  ))

  return {
    x: -(left + right) / 2 * scale,
    y: -(top + bottom) / 2 * scale,
    scale
  }
}
