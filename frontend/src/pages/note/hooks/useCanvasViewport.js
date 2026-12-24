import { useEffect, useEffectEvent, useRef } from 'react'
import { canvasScale } from '../../../features/notes/canvasStore.js'
import { canvasBounds, clamp } from '../components/canvasLayout.js'

function zoomViewport(viewport, factor, x, y) {
  const scale = factor == null ? 1 : clamp(viewport.scale * factor, canvasScale.min, canvasScale.max)
  const ratio = scale / viewport.scale
  return {
    x: x - (x - viewport.x) * ratio,
    y: y - (y - viewport.y) * ratio,
    scale
  }
}

export default function useCanvasViewport({ canvas, setCanvas, isSplit, selectedNoteId }) {
  const viewportRef = useRef(null)
  const viewport = canvas.viewport
  const drag = useRef(null)

  useEffect(() => () => drag.current?.abort(), [])

  function trackPointer(event, onMove) {
    drag.current?.abort()
    const controller = new AbortController()
    drag.current = controller
    const { pointerId, clientX, clientY } = event
    const options = { signal: controller.signal }
    const stop = e => {
      if (e.pointerId === pointerId) controller.abort()
    }
    window.addEventListener('pointermove', e => {
      if (e.pointerId === pointerId) onMove(e.clientX - clientX, e.clientY - clientY)
    }, options)
    window.addEventListener('pointerup', stop, options)
    window.addEventListener('pointercancel', stop, options)
    window.addEventListener('blur', () => controller.abort(), options)
  }

  const canvasPointAt = (clientX, clientY) => {
    const rect = viewportRef.current.getBoundingClientRect()
    return {
      x: Math.round((clientX - rect.left - viewport.x) / viewport.scale),
      y: Math.round((clientY - rect.top - viewport.y) / viewport.scale)
    }
  }

  function moveNode(event, node) {
    trackPointer(event, (dx, dy) => {
      const x = Math.round(node.x + dx / viewport.scale)
      const y = Math.round(node.y + dy / viewport.scale)
      setCanvas(current => ({
        ...current,
        nodes: current.nodes.map(item => item.id === node.id ? { ...item, x, y } : item)
      }))
    })
  }

  function panCanvas(event) {
    if (event.button !== 0 || event.target.closest('.notes-canvas-node, .notes-canvas-zoom, .notes-canvas-edge-hit')) return
    event.preventDefault()
    trackPointer(event, (dx, dy) => {
      setCanvas(current => ({
        ...current,
        viewport: { ...current.viewport, x: viewport.x + dx, y: viewport.y + dy }
      }))
    })
  }

  function zoomBy(factor, clientX, clientY) {
    const rect = viewportRef.current.getBoundingClientRect()
    const x = clientX == null ? rect.width / 2 : clientX - rect.left
    const y = clientY == null ? rect.height / 2 : clientY - rect.top
    setCanvas(current => ({
      ...current,
      viewport: zoomViewport(current.viewport, factor, x, y)
    }))
  }

  const handleWheel = useEffectEvent(event => {
    if (!event.ctrlKey && event.target.closest?.('.notes-canvas-node-body')) return
    event.preventDefault()
    const factor = event.ctrlKey ? Math.exp(-event.deltaY * 0.005) : event.deltaY < 0 ? 1.08 : 0.92
    zoomBy(factor, event.clientX, event.clientY)
  })

  useEffect(() => {
    const element = viewportRef.current
    const wheel = event => handleWheel(event)
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [])

  function fitCanvas(focusNoteId = null) {
    const rect = viewportRef.current?.getBoundingClientRect()
    if (!rect || !canvas.nodes.length) {
      setCanvas(current => ({ ...current, viewport: { x: 0, y: 0, scale: 1 } }))
      return
    }

    const focusedNode = focusNoteId
      ? canvas.nodes.find(node => node.type === 'note' && node.noteId === focusNoteId)
      : null
    const focusedIds = new Set(focusedNode ? [focusedNode.id] : [])

    if (focusedNode) {
      for (const edge of canvas.edges) {
        if (edge.from === focusedNode.id) focusedIds.add(edge.to)
        if (edge.to === focusedNode.id) focusedIds.add(edge.from)
      }
    }

    const visibleNodes = focusedNode
      ? canvas.nodes.filter(node => focusedIds.has(node.id))
      : canvas.nodes
    const { left, top, width: contentWidth, height: contentHeight } = canvasBounds(visibleNodes)
    const scale = clamp(Math.min((rect.width - 72) / contentWidth, (rect.height - 72) / contentHeight), 0.55, 1.15)

    setCanvas(current => ({
      ...current,
      viewport: {
        x: (rect.width - contentWidth * scale) / 2 - left * scale,
        y: (rect.height - contentHeight * scale) / 2 - top * scale,
        scale
      }
    }))
  }

  const fitSplit = useEffectEvent(() => fitCanvas(isSplit ? selectedNoteId : null))
  const wasSplit = useRef(false)
  useEffect(() => {
    if (isSplit || wasSplit.current) fitSplit()
    wasSplit.current = isSplit
  }, [isSplit, selectedNoteId])

  return { viewportRef, canvasPointAt, moveNode, panCanvas, zoomBy, fitCanvas }
}
