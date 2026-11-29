import { isEmptyMarkdownTemplate } from '../../../features/notes/markdownTemplates.js'

export const NODE_WIDTH = 320
export const NODE_HEIGHT = 240

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

export function noteLabel(note, t) {
  const text = isEmptyMarkdownTemplate(note?.text) ? '' : note?.text?.trim()
  return note?.title?.trim() || note?.phrase || text?.split('\n')[0] || t('pages.notes.untitled')
}

export function findCanvasSpace(center, nodes) {
  const stepX = NODE_WIDTH + 32
  const stepY = NODE_HEIGHT + 32
  const positions = [{ x: 0, y: 0 }]

  for (let ring = 1; ring <= 20; ring += 1) {
    positions.push(
      { x: ring, y: 0 },
      { x: 0, y: ring },
      { x: -ring, y: 0 },
      { x: 0, y: -ring },
      { x: ring, y: ring },
      { x: -ring, y: ring },
      { x: ring, y: -ring },
      { x: -ring, y: -ring }
    )
  }

  for (const offset of positions) {
    const candidate = {
      x: Math.round(center.x - NODE_WIDTH / 2 + offset.x * stepX),
      y: Math.round(center.y - NODE_HEIGHT / 2 + offset.y * stepY)
    }
    const overlaps = nodes.some(node =>
      candidate.x < node.x + NODE_WIDTH + 20
      && candidate.x + NODE_WIDTH + 20 > node.x
      && candidate.y < node.y + NODE_HEIGHT + 20
      && candidate.y + NODE_HEIGHT + 20 > node.y
    )

    if (!overlaps) return candidate
  }

  return {
    x: Math.max(Math.round(center.x), ...nodes.map(node => node.x + NODE_WIDTH + 32)),
    y: Math.round(center.y)
  }
}
