import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createCanvasEdge, createCanvasNode, canvasScale } from '../../../features/notes/canvasStore.js'
import { NOTE_DRAG_TYPE } from '../../../features/notes/noteConstants.js'
import CanvasNode from './CanvasNode.jsx'
import { clamp, findCanvasSpace, NODE_HEIGHT, NODE_WIDTH, noteLabel } from './canvasLayout.js'

function CanvasView({ canvas, setCanvas, notes, onOpenNote, t, isSplit, selectedNoteId }) {
  const viewportRef = useRef(null)
  const menuRef = useRef(null)
  const [selectedNodeId, setSelectedNodeId] = useState(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [connectFrom, setConnectFrom] = useState(null)
  const [dragOver, setDragOver] = useState(false)
  const viewport = canvas.viewport
  const nodeById = useMemo(() => new Map(canvas.nodes.map(node => [node.id, node])), [canvas.nodes])
  const noteById = useMemo(() => new Map(notes.map(note => [note.id, note])), [notes])
  const bounds = useMemo(() => {
    if (!canvas.nodes.length) {
      return { left: 0, top: 0, width: 1, height: 1 }
    }

    const left = Math.min(...canvas.nodes.map(node => node.x)) - 24
    const top = Math.min(...canvas.nodes.map(node => node.y)) - 24
    const right = Math.max(...canvas.nodes.map(node => node.x + NODE_WIDTH)) + 24
    const bottom = Math.max(...canvas.nodes.map(node => node.y + NODE_HEIGHT)) + 24

    return { left, top, width: right - left, height: bottom - top }
  }, [canvas.nodes])

  const updateCanvas = useCallback(update => {
    setCanvas(current => update(current))
  }, [setCanvas])

  const removeNode = useCallback(id => {
    updateCanvas(current => ({
      ...current,
      nodes: current.nodes.filter(node => node.id !== id),
      edges: current.edges.filter(edge => edge.from !== id && edge.to !== id)
    }))
    setSelectedNodeId(current => current === id ? null : current)
    if (connectFrom === id) {
      setConnectFrom(null)
      setConnecting(false)
    }
  }, [connectFrom, updateCanvas])

  useEffect(() => {
    const handleKeyDown = event => {
      if (event.key === 'Escape') {
        setConnecting(false)
        setConnectFrom(null)
        setMenuOpen(false)
      }

      const active = document.activeElement
      const isEditing = active && ['INPUT', 'TEXTAREA'].includes(active.tagName)

      if (!isEditing && (event.key === 'Delete' || event.key === 'Backspace') && selectedNodeId) {
        event.preventDefault()
        removeNode(selectedNodeId)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [connectFrom, removeNode, selectedNodeId])

  useEffect(() => {
    if (!menuOpen) {
      return undefined
    }

    const closeMenu = event => {
      if (!menuRef.current?.contains(event.target)) {
        setMenuOpen(false)
      }
    }

    window.addEventListener('pointerdown', closeMenu)
    return () => window.removeEventListener('pointerdown', closeMenu)
  }, [menuOpen])

  const canvasPointAt = (clientX, clientY) => {
    const rect = viewportRef.current.getBoundingClientRect()
    return {
      x: Math.round((clientX - rect.left - viewport.x) / viewport.scale),
      y: Math.round((clientY - rect.top - viewport.y) / viewport.scale)
    }
  }

  const addNode = (type, options = {}) => {
    const viewportBox = viewportRef.current?.getBoundingClientRect()
    const center = viewportBox
      ? canvasPointAt(viewportBox.left + viewportBox.width / 2, viewportBox.top + viewportBox.height / 2)
      : { x: 0, y: 0 }

    if (type === 'note') {
      const existing = canvas.nodes.find(node => node.type === 'note' && node.noteId === options.noteId)
      if (existing) {
        setSelectedNodeId(existing.id)
        setMenuOpen(false)
        return
      }
    }

    const node = createCanvasNode(type, {
      noteId: options.noteId,
      text: options.text,
      x: 0,
      y: 0
    })

    if (!node) {
      return
    }

    updateCanvas(current => {
      const position = options.position ?? findCanvasSpace(center, current.nodes)
      return { ...current, nodes: [...current.nodes, { ...node, ...position }] }
    })
    setSelectedNodeId(node.id)
    setMenuOpen(false)
  }

  const selectNode = id => {
    setSelectedNodeId(id)

    if (!connecting) {
      return
    }

    if (!connectFrom) {
      setConnectFrom(id)
      return
    }

    if (connectFrom !== id) {
      const exists = canvas.edges.some(edge =>
        (edge.from === connectFrom && edge.to === id) || (edge.from === id && edge.to === connectFrom)
      )

      if (!exists) {
        const edge = createCanvasEdge(connectFrom, id)
        updateCanvas(current => ({ ...current, edges: [...current.edges, edge] }))
      }
    }

    setConnecting(false)
    setConnectFrom(null)
  }

  const startNodeMove = (event, node) => {
    if (event.button !== 0 || connecting || event.target.closest('button')) {
      return
    }

    event.stopPropagation()
    event.preventDefault()
    setSelectedNodeId(node.id)
    const startX = event.clientX
    const startY = event.clientY
    const originX = node.x
    const originY = node.y
    const scale = viewport.scale

    const move = moveEvent => {
      const nextX = Math.round(originX + (moveEvent.clientX - startX) / scale)
      const nextY = Math.round(originY + (moveEvent.clientY - startY) / scale)
      updateCanvas(current => ({
        ...current,
        nodes: current.nodes.map(item => item.id === node.id ? { ...item, x: nextX, y: nextY } : item)
      }))
    }

    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
    }

    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
  }

  const panCanvas = event => {
    if (event.button !== 0 || event.target.closest('.notes-canvas-node, .notes-canvas-zoom, .notes-canvas-edge-hit')) {
      return
    }

    event.preventDefault()
    const startX = event.clientX
    const startY = event.clientY
    const originX = viewport.x
    const originY = viewport.y

    const move = moveEvent => {
      updateCanvas(current => ({
        ...current,
        viewport: {
          ...current.viewport,
          x: originX + moveEvent.clientX - startX,
          y: originY + moveEvent.clientY - startY
        }
      }))
    }

    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
    }

    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
  }

  const zoomAt = (scale, clientX, clientY) => {
    const nextScale = clamp(scale, canvasScale.min, canvasScale.max)
    const rect = viewportRef.current.getBoundingClientRect()
    const pointX = clientX == null ? rect.width / 2 : clientX - rect.left
    const pointY = clientY == null ? rect.height / 2 : clientY - rect.top
    const ratio = nextScale / viewport.scale

    updateCanvas(current => ({
      ...current,
      viewport: {
        x: pointX - (pointX - current.viewport.x) * ratio,
        y: pointY - (pointY - current.viewport.y) * ratio,
        scale: nextScale
      }
    }))
  }

  useEffect(() => {
    const element = viewportRef.current
    if (!element) return undefined

    const handleWheel = event => {
      // Scrolling inside a card is for its content; Ctrl+wheel still zooms the canvas.
      if (!event.ctrlKey && event.target.closest?.('.notes-canvas-node-body')) return

      // Trackpad pinch arrives as a Ctrl+wheel event. Keep the browser from
      // zooming the whole page and apply a smooth zoom to this canvas instead.
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      const pointX = event.clientX - rect.left
      const pointY = event.clientY - rect.top
      const factor = event.ctrlKey
        ? Math.exp(-event.deltaY * 0.005)
        : event.deltaY < 0 ? 1.08 : 0.92

      updateCanvas(current => {
        const currentViewport = current.viewport
        const scale = clamp(currentViewport.scale * factor, canvasScale.min, canvasScale.max)
        const ratio = scale / currentViewport.scale
        return {
          ...current,
          viewport: {
            x: pointX - (pointX - currentViewport.x) * ratio,
            y: pointY - (pointY - currentViewport.y) * ratio,
            scale
          }
        }
      })
    }

    element.addEventListener('wheel', handleWheel, { passive: false })
    return () => element.removeEventListener('wheel', handleWheel)
  }, [updateCanvas])

  const fitCanvas = useCallback((focusNoteId = null) => {
    const rect = viewportRef.current?.getBoundingClientRect()
    if (!rect || !canvas.nodes.length) {
      updateCanvas(current => ({ ...current, viewport: { x: 0, y: 0, scale: 1 } }))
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
    const left = Math.min(...visibleNodes.map(node => node.x))
    const top = Math.min(...visibleNodes.map(node => node.y))
    const right = Math.max(...visibleNodes.map(node => node.x + NODE_WIDTH))
    const bottom = Math.max(...visibleNodes.map(node => node.y + NODE_HEIGHT))
    const contentWidth = Math.max(1, right - left)
    const contentHeight = Math.max(1, bottom - top)
    const scale = clamp(Math.min((rect.width - 72) / contentWidth, (rect.height - 72) / contentHeight), 0.55, 1.15)

    updateCanvas(current => ({
      ...current,
      viewport: {
        x: (rect.width - contentWidth * scale) / 2 - left * scale,
        y: (rect.height - contentHeight * scale) / 2 - top * scale,
        scale
      }
    }))
  }, [canvas.edges, canvas.nodes, updateCanvas])

  const wasSplit = useRef(false)

  useEffect(() => {
    if (isSplit || wasSplit.current) {
      fitCanvas(isSplit ? selectedNoteId : null)
    }
    wasSplit.current = isSplit
  }, [fitCanvas, isSplit, selectedNoteId])

  const handleDrop = event => {
    event.preventDefault()
    setDragOver(false)
    const noteId = event.dataTransfer.getData(NOTE_DRAG_TYPE)

    if (!noteById.has(noteId)) {
      return
    }

    addNode('note', {
      noteId,
      position: canvasPointAt(event.clientX, event.clientY)
    })
  }

  return (
    <section className="notes-canvas-panel" aria-label={t('pages.notes.canvasMode')}>
      <div className="notes-canvas-toolbar">
        <div className="notes-canvas-add" ref={menuRef}>
          <button
            type="button"
            className="notes-tool-button"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(open => !open)}
          >
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>
            {t('pages.notes.addToCanvas')}
          </button>

          {menuOpen && (
            <div className="notes-canvas-menu" role="menu">
              <button type="button" role="menuitem" onClick={() => addNode('text')}>
                {t('pages.notes.createText')}
              </button>
              {notes.length > 0 && <span className="notes-canvas-menu-label">{t('pages.notes.materials')}</span>}
              {notes.map(note => (
                <button
                  key={note.id}
                  type="button"
                  role="menuitem"
                  title={noteLabel(note, t)}
                  onClick={() => addNode('note', { noteId: note.id })}
                >
                  {noteLabel(note, t)}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          className={`notes-tool-button ${connecting ? 'is-active' : ''}`}
          aria-pressed={connecting}
          onClick={() => {
            setConnecting(value => !value)
            setConnectFrom(null)
          }}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.5 10h7M10 6.5v7" /><circle cx="4.5" cy="10" r="2.5" /><circle cx="15.5" cy="10" r="2.5" /></svg>
          {connecting ? t('pages.notes.cancelConnect') : t('pages.notes.connect')}
        </button>

        {selectedNodeId && (
          <button type="button" className="notes-tool-button notes-tool-muted" onClick={() => removeNode(selectedNodeId)}>
            {t('pages.notes.removeCanvasNode')}
          </button>
        )}

        {connecting && (
          <span className="notes-canvas-status" aria-live="polite">
            {connectFrom ? t('pages.notes.connectSecond') : t('pages.notes.connectFirst')}
          </span>
        )}
      </div>

      <div
        ref={viewportRef}
        className={`notes-canvas-viewport ${dragOver ? 'is-drop-target' : ''} ${connecting ? 'is-connecting' : ''}`}
        onPointerDown={panCanvas}
        onDragOver={event => {
          if (event.dataTransfer.types.includes(NOTE_DRAG_TYPE)) {
            event.preventDefault()
            setDragOver(true)
          }
        }}
        onDragLeave={event => {
          if (event.currentTarget === event.target) setDragOver(false)
        }}
        onDrop={handleDrop}
      >
        <div
          className="notes-canvas-world"
          style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})` }}
        >
          {canvas.edges.length > 0 && (
            <svg
              className="notes-canvas-connectors"
              aria-label={t('pages.notes.connections')}
              style={{ left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height }}
              viewBox={`${bounds.left} ${bounds.top} ${bounds.width} ${bounds.height}`}
            >
              {canvas.edges.map(edge => {
                const from = nodeById.get(edge.from)
                const to = nodeById.get(edge.to)
                if (!from || !to) return null

                const x1 = from.x + NODE_WIDTH / 2
                const y1 = from.y + NODE_HEIGHT / 2
                const x2 = to.x + NODE_WIDTH / 2
                const y2 = to.y + NODE_HEIGHT / 2
                const curve = Math.max(40, Math.abs(x2 - x1) * 0.42)
                const path = `M ${x1} ${y1} C ${x1 + Math.sign(x2 - x1 || 1) * curve} ${y1}, ${x2 - Math.sign(x2 - x1 || 1) * curve} ${y2}, ${x2} ${y2}`

                return (
                  <g key={edge.id}>
                    <path className="notes-canvas-edge-hit" d={path} onClick={() => updateCanvas(current => ({ ...current, edges: current.edges.filter(item => item.id !== edge.id) }))} />
                    <path className="notes-canvas-edge" d={path} />
                  </g>
                )
              })}
            </svg>
          )}

          {canvas.nodes.map(node => (
            <CanvasNode
              key={node.id}
              node={node}
              note={node.type === 'note' ? noteById.get(node.noteId) : null}
              selected={selectedNodeId === node.id}
              connecting={connectFrom === node.id}
              connectionMode={connecting}
              t={t}
              onSelect={selectNode}
              onMoveStart={startNodeMove}
              onOpenNote={id => {
                onOpenNote(id)
                setSelectedNodeId(node.id)
              }}
              onChangeText={(id, text) => updateCanvas(current => ({
                ...current,
                nodes: current.nodes.map(item => item.id === id ? { ...item, text } : item)
              }))}
              onRemove={removeNode}
            />
          ))}
        </div>

        {canvas.nodes.length === 0 && (
          <div className="notes-canvas-empty">
            <h2>{t('pages.notes.emptyCanvasTitle')}</h2>
            <p>{t('pages.notes.emptyCanvasHint')}</p>
          </div>
        )}

        <div className="notes-canvas-zoom">
          <button type="button" aria-label={t('pages.notes.zoomOut')} onClick={() => zoomAt(viewport.scale / 1.15)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12" /></svg>
          </button>
          <button type="button" className="notes-canvas-zoom-value" title={t('pages.notes.resetZoom')} onClick={() => zoomAt(1)}>
            {Math.round(viewport.scale * 100)}%
          </button>
          <button type="button" aria-label={t('pages.notes.zoomIn')} onClick={() => zoomAt(viewport.scale * 1.15)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>
          </button>
          <span className="notes-zoom-divider" aria-hidden="true" />
          <button type="button" className="notes-canvas-fit" title={t('pages.notes.fitCanvas')} aria-label={t('pages.notes.fitCanvas')} onClick={fitCanvas}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 3H3v4m10-4h4v4M3 13v4h4m10-4v4h-4" /></svg>
          </button>
        </div>
      </div>
    </section>
  )
}

export default CanvasView
