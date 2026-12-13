const STORAGE_KEY = 'qwq.notes.canvas.v1'
export const CANVASES_STORAGE_KEY = 'qwq.notes.canvases.v1'
const LEGACY_CANVAS_ID = 'canvas:english'
const MIN_SCALE = 0.35
const MAX_SCALE = 2.5

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

function normalizeNode(node) {
  if (!node || typeof node !== 'object' || !node.id) {
    return null
  }

  if (node.type === 'note' && !node.noteId) {
    return null
  }

  if (node.type !== 'note' && node.type !== 'text') {
    return null
  }

  return {
    id: String(node.id),
    type: node.type,
    noteId: node.type === 'note' ? String(node.noteId) : null,
    text: node.type === 'text' && typeof node.text === 'string' ? node.text : '',
    x: isFiniteNumber(node.x) ? node.x : 0,
    y: isFiniteNumber(node.y) ? node.y : 0
  }
}

export function normalizeCanvas(value) {
  const source = value && typeof value === 'object' ? value : {}
  const nodes = Array.isArray(source.nodes)
    ? source.nodes.map(normalizeNode).filter(Boolean)
    : []
  const nodeIds = new Set(nodes.map(node => node.id))
  const edges = Array.isArray(source.edges)
    ? source.edges
      .filter(edge => edge && nodeIds.has(String(edge.from)) && nodeIds.has(String(edge.to)) && edge.from !== edge.to)
      .map(edge => ({
        id: edge.id == null ? `${edge.from}-${edge.to}` : String(edge.id),
        from: String(edge.from),
        to: String(edge.to)
      }))
    : []
  const viewport = source.viewport && typeof source.viewport === 'object' ? source.viewport : {}
  const scale = isFiniteNumber(viewport.scale) ? viewport.scale : 1

  return {
    nodes,
    edges,
    viewport: {
      x: isFiniteNumber(viewport.x) ? viewport.x : 0,
      y: isFiniteNumber(viewport.y) ? viewport.y : 0,
      scale: Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale))
    }
  }
}

export function readCanvas() {
  if (typeof window === 'undefined') {
    return normalizeCanvas(null)
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    return normalizeCanvas(raw ? JSON.parse(raw) : null)
  } catch {
    return normalizeCanvas(null)
  }
}

export function writeCanvas(canvas) {
  if (typeof window === 'undefined') {
    return
  }

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeCanvas(canvas)))
  } catch {
    return
  }
}

export function readCanvases() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(CANVASES_STORAGE_KEY) ?? 'null')
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      return {
        [LEGACY_CANVAS_ID]: normalizeCanvas(stored[LEGACY_CANVAS_ID] ?? readCanvas()),
        ...Object.fromEntries(Object.entries(stored).map(([id, value]) => [id, normalizeCanvas(value)]))
      }
    }
  } catch { /* Preserve the old canvas if the new collection is invalid. */ }
  return { [LEGACY_CANVAS_ID]: readCanvas() }
}

export function writeCanvases(canvases) {
  try {
    const normalized = Object.fromEntries(Object.entries(canvases).map(([id, value]) => [id, normalizeCanvas(value)]))
    window.localStorage.setItem(CANVASES_STORAGE_KEY, JSON.stringify(normalized))
    if (normalized[LEGACY_CANVAS_ID]) writeCanvas(normalized[LEGACY_CANVAS_ID])
    else window.localStorage.removeItem(STORAGE_KEY)
    return true
  } catch {
    return false
  }
}

export function emptyCanvas() {
  return normalizeCanvas(null)
}

export function createCanvasNode(type, options = {}) {
  const id = typeof crypto !== 'undefined' && crypto.randomUUID
    ? `canvas-${crypto.randomUUID()}`
    : `canvas-${Date.now()}-${Math.random().toString(16).slice(2)}`

  return normalizeNode({
    id,
    type,
    noteId: options.noteId,
    text: options.text ?? '',
    x: options.x,
    y: options.y
  })
}

export function createCanvasEdge(from, to) {
  return {
    id: `${from}-${to}`,
    from,
    to
  }
}

export function removeNoteFromCanvas(canvas, noteId) {
  return removeNotesFromCanvas(canvas, new Set([String(noteId)]))
}

export function removeNotesFromCanvas(canvas, noteIds) {
  const normalized = normalizeCanvas(canvas)
  const removedNodeIds = new Set(normalized.nodes
    .filter(node => node.type === 'note' && noteIds.has(node.noteId))
    .map(node => node.id))

  if (removedNodeIds.size === 0) {
    return normalized
  }

  return {
    ...normalized,
    nodes: normalized.nodes.filter(node => !removedNodeIds.has(node.id)),
    edges: normalized.edges.filter(edge => !removedNodeIds.has(edge.from) && !removedNodeIds.has(edge.to))
  }
}

export const canvasScale = { min: MIN_SCALE, max: MAX_SCALE }
