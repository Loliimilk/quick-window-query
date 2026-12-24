import { useEffect, useMemo, useRef, useState } from 'react'
import { createCanvasEdge, createCanvasNode } from '../../../features/notes/canvasStore.js'
import { NOTE_DRAG_TYPE } from '../../../features/notes/noteConstants.js'
import CanvasNode from './CanvasNode.jsx'
import { canvasBounds, findCanvasSpace, NODE_HEIGHT, NODE_WIDTH, noteLabel } from './canvasLayout.js'
import ZoomControls from './ZoomControls.jsx'
import useCanvasViewport from '../hooks/useCanvasViewport.js'

function CanvasView({ canvas, setCanvas, notes, onOpenNote, t, isSplit, selectedNoteId }) {
  const { viewportRef, canvasPointAt, moveNode, panCanvas, zoomBy, fitCanvas } =
    useCanvasViewport({ canvas, setCanvas, isSplit, selectedNoteId })
  const menuRef = useRef(null)
  const [selectedNodeId, setSelectedNodeId] = useState(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [connectFrom, setConnectFrom] = useState(null)
  const [dragOver, setDragOver] = useState(false)
  const viewport = canvas.viewport
  const nodeById = useMemo(() => new Map(canvas.nodes.map(node => [node.id, node])), [canvas.nodes])
  const noteById = useMemo(() => new Map(notes.map(note => [note.id, note])), [notes])
  const bounds = useMemo(() => canvasBounds(canvas.nodes, 24), [canvas.nodes])

  const removeNode = id => {
    setCanvas(current => ({
      ...current,
      nodes: current.nodes.filter(node => node.id !== id),
      edges: current.edges.filter(edge => edge.from !== id && edge.to !== id)
    }))
    setSelectedNodeId(current => current === id ? null : current)
    if (connectFrom === id) {
      setConnectFrom(null)
      setConnecting(false)
    }
  }

  const handleKeyDown = event => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      setConnecting(false)
      setConnectFrom(null)
      setMenuOpen(false)
      return
    }
    if (!selectedNodeId || !['Delete', 'Backspace'].includes(event.key)) return
    if (event.target.isContentEditable || event.target.closest('input, textarea, select')) return
    event.preventDefault()
    removeNode(selectedNodeId)
  }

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

    setCanvas(current => {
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
        setCanvas(current => ({ ...current, edges: [...current.edges, edge] }))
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
    event.currentTarget.closest('[data-canvas-node]').focus({ preventScroll: true })
    setSelectedNodeId(node.id)
    moveNode(event, node)
  }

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
    <section onKeyDown={handleKeyDown} className="notes-canvas-panel" aria-label={t('pages.notes.canvasMode')}>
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
                    <path className="notes-canvas-edge-hit" d={path} onClick={() => setCanvas(current => ({ ...current, edges: current.edges.filter(item => item.id !== edge.id) }))} />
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
              onChangeText={(id, text) => setCanvas(current => ({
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

        <ZoomControls scale={viewport.scale} onZoom={zoomBy} onReset={() => zoomBy()}
          onFit={() => fitCanvas()} label={t('pages.notes.canvasMode')} t={t} />
      </div>
    </section>
  )
}

export default CanvasView
