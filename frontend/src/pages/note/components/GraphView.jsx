import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createGraphModel, createGraphSprings, fitGraphViewport, graphScale, layoutGraph, resolveGraphCollisions, stepGraphPhysics } from './graphModel.js'
import GraphSettings from './GraphSettings.jsx'

const defaultGraphSettings = {
  search: '', orphans: true, nodeSize: 1, linkThickness: 1,
  center: 0.009, charge: 90, linkStrength: 0.018, linkDistance: 110
}

function svgPointAt(svg, event) {
  const matrix = svg.getScreenCTM()
  if (!matrix) return { x: event.clientX, y: event.clientY }
  const point = svg.createSVGPoint()
  point.x = event.clientX
  point.y = event.clientY
  return point.matrixTransform(matrix.inverse())
}

function graphPointAt(svg, event, size, viewport) {
  const point = svgPointAt(svg, event)
  return {
    x: (point.x - size.width / 2 - viewport.x) / viewport.scale,
    y: (point.y - size.height / 2 - viewport.y) / viewport.scale
  }
}

function markNodeDragMovement(nodeDrag, event) {
  if (!nodeDrag.moved && Math.hypot(event.clientX - nodeDrag.screenX, event.clientY - nodeDrag.screenY) >= 4) {
    nodeDrag.moved = true
  }
}

function compactGraphLabel(label) {
  const characters = Array.from(label)
  return characters.length > 36 ? `${characters.slice(0, 35).join('').trimEnd()}…` : label
}

export default function GraphView({ notes, canvasDocuments, canvases, onOpenDocument, automaticTopics, t }) {
  const svgRef = useRef(null)
  const panRef = useRef(null)
  const nodeDragRef = useRef(null)
  const physicsRef = useRef(null)
  const suppressNextOpenRef = useRef(false)
  const initialFitRef = useRef(false)
  const userViewportRef = useRef(false)
  const [size, setSize] = useState({ width: 1200, height: 800 })
  const [viewport, setViewport] = useState({ x: 0, y: 0, scale: 1 })
  const [panning, setPanning] = useState(false)
  const [draggingNodeId, setDraggingNodeId] = useState(null)
  const [physicsActive, setPhysicsActive] = useState(false)
  const [nodeOffsets, setNodeOffsets] = useState(() => new Map())
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settings, setSettings] = useState(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem('qwq-graph-settings') ?? '{}')
      const result = { ...defaultGraphSettings }
      for (const key of Object.keys(result)) {
        const value = saved?.[key]
        if (typeof value !== typeof result[key]) continue
        if (typeof value === 'number' && !Number.isFinite(value)) continue
        result[key] = value
      }
      return result
    } catch { return { ...defaultGraphSettings } }
  })
  const [saveError, setSaveError] = useState(false)
  const saveSettings = next => {
    setSettings(next)
    try {
      window.localStorage.setItem('qwq-graph-settings', JSON.stringify(next))
      setSaveError(false)
    } catch {
      setSaveError(true)
    }
  }
  const changeSetting = (key, value) => {
    if (key !== 'nodeSize' && key !== 'linkThickness') { setNodeOffsets(new Map()); userViewportRef.current = false }
    saveSettings({ ...settings, [key]: value })
  }
  const [hoveredNodeId, setHoveredNodeId] = useState(null)
  const [focusedNodeId, setFocusedNodeId] = useState(null)
  const [selectedTopic, setSelectedTopic] = useState(null)
  const fadedEdgeGradient = useId()
  const changeTopic = id => {
    setHoveredNodeId(null)
    setFocusedNodeId(null)
    setSelectedTopic(current => current === id ? null : id)
  }
  const deferredNotes = useDeferredValue(notes)
  const fullGraph = useMemo(() => createGraphModel(deferredNotes, canvasDocuments, canvases, t, automaticTopics), [deferredNotes, canvasDocuments, canvases, t, automaticTopics])
  const graph = useMemo(() => {
    const connected = new Set(fullGraph.edges.flatMap(edge => [edge.from, edge.to]))
    const search = settings.search.trim().toLocaleLowerCase()
    const nodes = fullGraph.nodes.filter(node =>
      (settings.orphans || connected.has(node.id)) && (!search || node.label.toLocaleLowerCase().includes(search)))
    const topicEdges = fullGraph.edges.filter(edge => edge.from === selectedTopic || edge.to === selectedTopic)
    const topicNodes = new Set(topicEdges.flatMap(edge => [edge.from, edge.to]))
    const filtered = topicNodes.size ? nodes.filter(node => topicNodes.has(node.id)) : nodes
    const visible = new Set(filtered.map(node => node.id))
    return { nodes: filtered, edges: fullGraph.edges.filter(edge => visible.has(edge.from) && visible.has(edge.to)) }
  }, [fullGraph, settings.orphans, settings.search, selectedTopic])
  const layoutKey = JSON.stringify([
    graph.nodes.map(node => node.id),
    graph.edges.map(edge => edge.id),
    settings.center, settings.charge, settings.linkStrength, settings.linkDistance
  ])
  const labelsKey = JSON.stringify(graph.nodes.map(node => [node.id, compactGraphLabel(node.label)]))
  // Layout depends on IDs and edges; title edits only need fresh labels and bounds.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const positionedNodes = useMemo(() => layoutGraph(graph.nodes, graph.edges, settings), [layoutKey])
  const basePositionsById = useMemo(() => new Map(positionedNodes.map(node => [node.id, node])), [positionedNodes])
  const visibleNodes = useMemo(() => positionedNodes.map(node => {
    const offset = nodeOffsets.get(node.id)
    return offset ? { ...node, x: node.x + offset.x, y: node.y + offset.y } : node
  }), [nodeOffsets, positionedNodes])
  const positionsById = useMemo(() => new Map(visibleNodes.map(node => [node.id, node])), [visibleNodes])
  const documentsById = useMemo(() => new Map(graph.nodes.map(node => [node.id, node])), [graph.nodes])
  const hiddenLinks = useMemo(() => {
    const links = new Map()
    if (!selectedTopic) return links
    for (const edge of fullGraph.edges) {
      const from = documentsById.get(edge.from)
      const to = documentsById.get(edge.to)
      const note = from?.kind === 'note' && !to ? from : to?.kind === 'note' && !from ? to : null
      if (note) links.set(note.id, (links.get(note.id) ?? 0) + 1)
    }
    return links
  }, [selectedTopic, fullGraph.edges, documentsById])
  const activeNodeId = hoveredNodeId && documentsById.has(hoveredNodeId)
    ? hoveredNodeId
    : focusedNodeId && documentsById.has(focusedNodeId) ? focusedNodeId : null
  const relatedNodeIds = useMemo(() => {
    if (!activeNodeId) return new Set()
    const related = new Set([activeNodeId])
    for (const edge of graph.edges) {
      if (edge.from === activeNodeId) related.add(edge.to)
      if (edge.to === activeNodeId) related.add(edge.from)
    }
    return related
  }, [activeNodeId, graph.edges])
  const measureLabelWidths = useCallback(() => {
    const widths = new Map()
    const nodeElements = svgRef.current?.querySelectorAll('.notes-graph-node[data-node-id]') ?? []
    nodeElements.forEach(element => {
      const label = element.querySelector('text')
      const width = label?.getComputedTextLength?.()
      if (Number.isFinite(width)) widths.set(element.dataset.nodeId, width + 8)
    })
    return widths
  }, [])

  const offsetsForPoints = useCallback(points => {
    const offsets = new Map()
    for (const point of points) {
      const base = basePositionsById.get(point.id)
      if (!base) continue
      const offset = { x: point.x - base.x, y: point.y - base.y }
      if (Math.hypot(offset.x, offset.y) > 0.1) offsets.set(point.id, offset)
    }
    return offsets
  }, [basePositionsById])
  const schedulePhysicsFrame = () => {
    const simulation = physicsRef.current
    if (!simulation || simulation.frameId != null || simulation.reducedMotion) return
    simulation.frameId = window.requestAnimationFrame(timestamp => {
      if (physicsRef.current !== simulation) return
      simulation.frameId = null
      if (simulation.layoutKey !== layoutKey) return

      const elapsed = simulation.lastFrame == null ? 16.667 : timestamp - simulation.lastFrame
      const frameScale = Math.max(0.5, Math.min(2, elapsed / 16.667))
      simulation.lastFrame = timestamp
      if (simulation.dragTargetDirty) {
        const draggedPoint = simulation.positions.get(simulation.nodeId)
        if (draggedPoint) {
          simulation.positions.set(simulation.nodeId, {
            ...draggedPoint,
            x: simulation.dragTarget.x,
            y: simulation.dragTarget.y
          })
        }
        simulation.dragTargetDirty = false
      }
      const result = stepGraphPhysics(
        [...simulation.positions.values()],
        simulation.velocities,
        simulation.pointerDown ? simulation.nodeId : null,
        frameScale,
        simulation.linkSprings,
        simulation.centerTarget,
        simulation.settings
      )
      simulation.positions = new Map(result.points.map(point => [point.id, point]))
      simulation.velocities = result.velocities
      simulation.maxSpeed = result.maxSpeed
      setNodeOffsets(offsetsForPoints(result.points))

      if (result.maxSpeed > 0.07 || simulation.dragTargetDirty) {
        schedulePhysicsFrame()
      } else if (!simulation.pointerDown) {
        physicsRef.current = null
        setPhysicsActive(false)
      }
    })
  }
  const cancelGraphPhysics = (rollback = false, snapshot = null) => {
    const simulation = physicsRef.current
    if (simulation?.frameId != null) window.cancelAnimationFrame(simulation.frameId)
    physicsRef.current = null
    if (rollback) {
      const offsets = snapshot ?? simulation?.startOffsets ?? new Map()
      setNodeOffsets(new Map([...offsets].filter(([id]) => basePositionsById.has(id))))
    }
    setPhysicsActive(false)
  }

  useEffect(() => () => {
    const simulation = physicsRef.current
    if (simulation?.frameId != null) window.cancelAnimationFrame(simulation.frameId)
    physicsRef.current = null
  }, [])

  useEffect(() => {
    const simulation = physicsRef.current
    if (!simulation) return
    const isStale = simulation.layoutKey !== layoutKey
      || simulation.viewport.x !== viewport.x
      || simulation.viewport.y !== viewport.y
      || simulation.viewport.scale !== viewport.scale
      || simulation.size.width !== size.width
      || simulation.size.height !== size.height
    if (!isStale) return
    if (nodeDragRef.current) nodeDragRef.current.invalid = true
    if (simulation.frameId != null) window.cancelAnimationFrame(simulation.frameId)
    physicsRef.current = null
    setNodeOffsets(new Map([...simulation.startOffsets].filter(([id]) => basePositionsById.has(id))))
    setPhysicsActive(false)
  }, [basePositionsById, layoutKey, size.height, size.width, viewport.scale, viewport.x, viewport.y])

  useEffect(() => {
    const mediaQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!mediaQuery) return undefined
    const handlePreferenceChange = event => {
      const simulation = physicsRef.current
      if (!simulation) return
      simulation.reducedMotion = event.matches
      if (!event.matches) return
      if (simulation.frameId != null) window.cancelAnimationFrame(simulation.frameId)
      simulation.frameId = null
      if (simulation.dragTargetDirty) {
        const draggedPoint = simulation.positions.get(simulation.nodeId)
        if (draggedPoint) simulation.positions.set(simulation.nodeId, {
          ...draggedPoint,
          x: simulation.dragTarget.x,
          y: simulation.dragTarget.y
        })
        simulation.dragTargetDirty = false
      }
      const points = [...simulation.positions.values()]
      const resolved = resolveGraphCollisions(points, simulation.pointerDown ? simulation.nodeId : null)
      simulation.positions = new Map(resolved.map(point => [point.id, point]))
      simulation.velocities = new Map()
      simulation.maxSpeed = 0
      setNodeOffsets(offsetsForPoints(resolved))
      if (!simulation.pointerDown) {
        physicsRef.current = null
        setPhysicsActive(false)
      }
    }
    if (mediaQuery.addEventListener) mediaQuery.addEventListener('change', handlePreferenceChange)
    else mediaQuery.addListener?.(handlePreferenceChange)
    return () => {
      if (mediaQuery.removeEventListener) mediaQuery.removeEventListener('change', handlePreferenceChange)
      else mediaQuery.removeListener?.(handlePreferenceChange)
    }
  }, [offsetsForPoints])

  useEffect(() => {
    const element = svgRef.current
    if (!element || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(entries => {
      const { width, height } = entries[0].contentRect
      const nextSize = { width: Math.max(1, width), height: Math.max(1, height) }
      setSize(nextSize)
      if (!initialFitRef.current && width > 0 && height > 0) {
        initialFitRef.current = true
        setViewport(fitGraphViewport(positionedNodes, width, height, measureLabelWidths()))
      }
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [positionedNodes, measureLabelWidths])

  useEffect(() => {
    if (!initialFitRef.current || userViewportRef.current || nodeDragRef.current) return undefined
    const timeout = window.setTimeout(() => {
      if (userViewportRef.current || nodeDragRef.current) return
      setViewport(fitGraphViewport(visibleNodes, size.width, size.height, measureLabelWidths()))
    }, 400)
    return () => window.clearTimeout(timeout)
  }, [draggingNodeId, labelsKey, layoutKey, measureLabelWidths, size.height, size.width, visibleNodes])

  useEffect(() => {
    const element = svgRef.current
    if (!element) return undefined
    const handleWheel = event => {
      event.preventDefault()
      userViewportRef.current = true
      const point = svgPointAt(element, event)
      const factor = event.ctrlKey
        ? Math.exp(-event.deltaY * 0.005)
        : event.deltaY < 0 ? 1.1 : 0.9
      setViewport(current => {
        const scale = Math.max(graphScale.min, Math.min(graphScale.max, current.scale * factor))
        const ratio = scale / current.scale
        const centerX = point.x - size.width / 2
        const centerY = point.y - size.height / 2
        return {
          x: centerX - (centerX - current.x) * ratio,
          y: centerY - (centerY - current.y) * ratio,
          scale
        }
      })
    }
    element.addEventListener('wheel', handleWheel, { passive: false })
    return () => element.removeEventListener('wheel', handleWheel)
  }, [size])

  const fitGraph = () => {
    userViewportRef.current = false
    setViewport(fitGraphViewport(visibleNodes, size.width, size.height, measureLabelWidths()))
  }
  const zoomBy = factor => {
    userViewportRef.current = true
    setViewport(current => {
      const scale = Math.max(graphScale.min, Math.min(graphScale.max, current.scale * factor))
      const ratio = scale / current.scale
      return { x: current.x * ratio, y: current.y * ratio, scale }
    })
  }
  const startPan = event => {
    if (event.button !== 0 || event.target.closest?.('.notes-graph-node')) return
    userViewportRef.current = true
    const point = svgPointAt(event.currentTarget, event)
    panRef.current = { pointerId: event.pointerId, point, viewport }
    event.currentTarget.setPointerCapture(event.pointerId)
    setPanning(true)
    event.preventDefault()
  }
  const startNodeDrag = (event, nodeId) => {
    if (event.button !== 0) return
    const baseNode = basePositionsById.get(nodeId)
    const visibleNode = positionsById.get(nodeId)
    const svg = svgRef.current
    if (!baseNode || !visibleNode || !svg) return
    const point = graphPointAt(svg, event, size, viewport)
    const startOffsets = new Map(nodeOffsets)
    const centerTarget = visibleNodes.reduce((center, node) => ({
      x: center.x + node.x / visibleNodes.length,
      y: center.y + node.y / visibleNodes.length
    }), { x: 0, y: 0 })
    const startPositions = new Map(visibleNodes.map(node => [node.id, { ...node }]))
    physicsRef.current = {
      nodeId,
      positions: new Map(startPositions),
      startPositions,
      linkSprings: createGraphSprings(visibleNodes, graph.edges, settings),
      settings,
      physicsStarted: false,
      centerTarget,
      velocities: new Map(),
      dragTarget: { x: visibleNode.x, y: visibleNode.y },
      dragTargetDirty: false,
      frameId: null,
      lastFrame: null,
      maxSpeed: 0,
      pointerDown: true,
      reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
      startOffsets,
      layoutKey,
      viewport,
      size
    }
    nodeDragRef.current = {
      nodeId,
      pointerId: event.pointerId,
      point,
      startX: visibleNode.x,
      startY: visibleNode.y,
      baseX: baseNode.x,
      baseY: baseNode.y,
      screenX: event.clientX,
      screenY: event.clientY,
      viewport,
      size,
      layoutKey,
      captureTarget: event.currentTarget,
      startOffsets,
      moved: false
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDraggingNodeId(nodeId)
    event.preventDefault()
    event.stopPropagation()
  }
  const updateDragTarget = (nodeDrag, event) => {
    const simulation = physicsRef.current
    if (!simulation) return
    const point = graphPointAt(svgRef.current, event, nodeDrag.size, nodeDrag.viewport)
    const x = nodeDrag.startX + point.x - nodeDrag.point.x
    const y = nodeDrag.startY + point.y - nodeDrag.point.y
    simulation.dragTarget = { x, y }
    simulation.dragTargetDirty = true
    if (simulation.reducedMotion) {
      simulation.positions.set(nodeDrag.nodeId, {
        ...simulation.positions.get(nodeDrag.nodeId),
        x,
        y
      })
      const resolved = resolveGraphCollisions([...simulation.positions.values()], nodeDrag.nodeId)
      simulation.positions = new Map(resolved.map(item => [item.id, item]))
      simulation.dragTargetDirty = false
      setNodeOffsets(offsetsForPoints(resolved))
      return
    }
    if (!simulation.physicsStarted) {
      simulation.physicsStarted = true
      setPhysicsActive(true)
    }
    schedulePhysicsFrame()
  }
  const finishNodeDrag = (event, { rollback = false } = {}) => {
    const nodeDrag = nodeDragRef.current
    if (!nodeDrag || (event && nodeDrag.pointerId !== event.pointerId)) return
    nodeDragRef.current = null
    suppressNextOpenRef.current = event?.type === 'pointerup' && nodeDrag.moved
    if (rollback) {
      cancelGraphPhysics(true, nodeDrag.startOffsets)
    } else {
      const simulation = physicsRef.current
      if (simulation) {
        simulation.pointerDown = false
        if (simulation.reducedMotion) {
          const resolved = resolveGraphCollisions([...simulation.positions.values()])
          simulation.positions = new Map(resolved.map(point => [point.id, point]))
          setNodeOffsets(offsetsForPoints(resolved))
          cancelGraphPhysics()
        } else if (simulation.frameId == null) {
          if (simulation.dragTargetDirty || simulation.maxSpeed > 0.07) schedulePhysicsFrame()
          else cancelGraphPhysics()
        }
      }
    }
    if (event?.type !== 'pointerup') {
      try {
        if (nodeDrag.captureTarget.hasPointerCapture(nodeDrag.pointerId)) {
          nodeDrag.captureTarget.releasePointerCapture(nodeDrag.pointerId)
        }
      } catch {
        // The browser may already have released capture while removing the node.
      }
    }
    setDraggingNodeId(null)
  }
  const movePointer = event => {
    const nodeDrag = nodeDragRef.current
    if (nodeDrag) {
      if (nodeDrag.pointerId !== event.pointerId) return
      markNodeDragMovement(nodeDrag, event)
      if (nodeDrag.invalid) return
      const transformChanged = nodeDrag.viewport.x !== viewport.x
        || nodeDrag.viewport.y !== viewport.y
        || nodeDrag.viewport.scale !== viewport.scale
        || nodeDrag.size.width !== size.width
        || nodeDrag.size.height !== size.height
      if (nodeDrag.layoutKey !== layoutKey || transformChanged || !basePositionsById.has(nodeDrag.nodeId)) {
        nodeDrag.invalid = true
        cancelGraphPhysics(true, nodeDrag.startOffsets)
        return
      }
      if (!nodeDrag.moved) return
      userViewportRef.current = true
      updateDragTarget(nodeDrag, event)
      return
    }
    const drag = panRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const point = svgPointAt(event.currentTarget, event)
    setViewport({
      ...drag.viewport,
      x: drag.viewport.x + point.x - drag.point.x,
      y: drag.viewport.y + point.y - drag.point.y
    })
  }
  const endPointer = event => {
    const nodeDrag = nodeDragRef.current
    if (nodeDrag?.pointerId === event.pointerId) {
      if (event.type === 'pointerup') markNodeDragMovement(nodeDrag, event)
      const dragIsStale = nodeDrag.invalid
        || nodeDrag.layoutKey !== layoutKey
        || nodeDrag.viewport.x !== viewport.x
        || nodeDrag.viewport.y !== viewport.y
        || nodeDrag.viewport.scale !== viewport.scale
        || nodeDrag.size.width !== size.width
        || nodeDrag.size.height !== size.height
        || !basePositionsById.has(nodeDrag.nodeId)
      if (event.type === 'pointerup' && !dragIsStale && nodeDrag.moved) {
        userViewportRef.current = true
        updateDragTarget(nodeDrag, event)
      }
      finishNodeDrag(event, { rollback: dragIsStale || event.type === 'pointercancel' })
    }
    if (panRef.current?.pointerId !== event.pointerId) return
    panRef.current = null
    setPanning(false)
  }
  const transform = `translate(${size.width / 2 + viewport.x} ${size.height / 2 + viewport.y}) scale(${viewport.scale})`
  const topicPosition = positionsById.get(selectedTopic)

  return (
    <div className="notes-graph-view" style={{ '--graph-edge-width': settings.linkThickness }}>
      {saveError && (
        <div className="notes-save-error" role="alert">
          {t('pages.notes.graphSaveFailed')}
          <button type="button" onClick={() => saveSettings(settings)}>{t('pages.notes.retrySave')}</button>
        </div>
      )}
      <GraphSettings open={settingsOpen} onToggle={() => setSettingsOpen(value => !value)}
        settings={settings} onChange={changeSetting}
        onReset={() => { setNodeOffsets(new Map()); userViewportRef.current = false; saveSettings({ ...defaultGraphSettings }) }} t={t} />
      <svg
        ref={svgRef}
        className={`notes-graph-svg ${panning ? 'is-panning' : ''}`}
        viewBox={`0 0 ${size.width} ${size.height}`}
        role="group"
        aria-label={t('pages.notes.graphView')}
        data-highlighted={activeNodeId ? 'true' : 'false'}
        data-physics-active={physicsActive ? 'true' : undefined}
        onPointerDown={startPan}
        onPointerMove={movePointer}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
      >
        <defs>
          <linearGradient id={fadedEdgeGradient} gradientUnits="userSpaceOnUse" x1="0" x2="110">
            <stop offset="0" stopColor="#bdbdbd" stopOpacity=".24" />
            <stop offset=".25" stopColor="#bdbdbd" stopOpacity=".08" />
            <stop offset="1" stopColor="#bdbdbd" stopOpacity="0" />
          </linearGradient>
        </defs>
        <g transform={transform}>
          <g className="notes-graph-faded-links" aria-hidden="true" pointerEvents="none">
            {topicPosition && [...hiddenLinks].map(([id, count]) => {
              const point = positionsById.get(id)
              if (!point) return null
              const direction = Math.atan2(point.y - topicPosition.y, point.x - topicPosition.x) * 180 / Math.PI
              const rays = Math.min(count, 3)
              return (
                <g key={id} transform={`translate(${point.x} ${point.y})`}>
                  {Array.from({ length: rays }, (_, index) => (
                    <line key={index} x1="0" y1="0" x2="110" y2="0"
                      transform={`rotate(${direction + (index - (rays - 1) / 2) * 35})`}
                      stroke={`url(#${fadedEdgeGradient})`} strokeWidth={settings.linkThickness} />
                  ))}
                </g>
              )
            })}
          </g>
          <g className="notes-graph-edges" aria-hidden="true">
            {graph.edges.map(edge => {
              const from = positionsById.get(edge.from)
              const to = positionsById.get(edge.to)
              if (!from || !to) return null
              const isRelated = edge.from === activeNodeId || edge.to === activeNodeId
              return <line key={edge.id} data-related={isRelated ? 'true' : undefined} x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
            })}
          </g>
          {visibleNodes.map(node => {
            const document = documentsById.get(node.id)
            if (!document) return null
            const label = compactGraphLabel(document.label)
            return (
              <g
                key={node.id}
                className="notes-graph-node"
                data-active={activeNodeId === node.id ? 'true' : undefined}
                data-dragging={draggingNodeId === node.id ? 'true' : undefined}
                data-dimmed={activeNodeId && !relatedNodeIds.has(node.id) ? 'true' : undefined}
                data-kind={document.kind}
                data-node-id={node.id}
                data-related={activeNodeId && relatedNodeIds.has(node.id) ? 'true' : undefined}
                transform={`translate(${node.x} ${node.y})`}
                role="button"
                tabIndex={0}
                aria-label={document.label}
                onPointerDown={event => startNodeDrag(event, node.id)}
                onPointerEnter={() => setHoveredNodeId(node.id)}
                onPointerLeave={() => setHoveredNodeId(current => current === node.id ? null : current)}
                onLostPointerCapture={event => finishNodeDrag(event, { rollback: true })}
                onFocus={event => {
                  if (event.currentTarget.matches(':focus-visible')) setFocusedNodeId(node.id)
                }}
                onBlur={() => setFocusedNodeId(current => current === node.id ? null : current)}
                onClick={event => {
                  if (suppressNextOpenRef.current) {
                    suppressNextOpenRef.current = false
                    return
                  }
                  if (document.kind === 'topic') changeTopic(node.id)
                  else onOpenDocument(node.id, event.ctrlKey)
                }}
                onKeyDown={event => {
                  if (event.key !== 'Enter' && event.key !== ' ') return
                  event.preventDefault()
                  if (document.kind === 'topic') changeTopic(node.id)
                  else onOpenDocument(node.id, event.ctrlKey)
                }}
              >
                <title>{document.label}</title>
                <circle className="notes-graph-hit" r="19" />
                <circle className="notes-graph-dot" style={{ '--topic-color': document.color }} r={(6 + Math.min(2, Math.sqrt(node.degree))) * settings.nodeSize} />
                <text className="notes-graph-label-hit" x="0" y="24" textAnchor="middle" aria-hidden="true" pointerEvents="all">{label}</text>
                <text x="0" y="24" textAnchor="middle">{label}</text>
              </g>
            )
          })}
        </g>
      </svg>

      {selectedTopic && <button className="notes-graph-clear-topic notes-tool-button" type="button" onClick={() => changeTopic(null)}>{t('pages.notes.allGraphTopics')}</button>}
      <div className="notes-canvas-zoom notes-graph-controls" role="group" aria-label={t('pages.notes.graphView')}>
        <button type="button" aria-label={t('pages.notes.zoomOut')} title={t('pages.notes.zoomOut')} onClick={() => zoomBy(1 / 1.15)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12" /></svg>
        </button>
        <button type="button" className="notes-canvas-zoom-value" title={t('pages.notes.resetZoom')} onClick={() => {
          userViewportRef.current = true
          setViewport({ x: 0, y: 0, scale: 1 })
        }}>
          {Math.round(viewport.scale * 100)}%
        </button>
        <button type="button" aria-label={t('pages.notes.zoomIn')} title={t('pages.notes.zoomIn')} onClick={() => zoomBy(1.15)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>
        </button>
        <span className="notes-zoom-divider" aria-hidden="true" />
        <button type="button" className="notes-canvas-fit" aria-label={t('pages.notes.fitCanvas')} title={t('pages.notes.fitCanvas')} onClick={fitGraph}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 3H3v4m10-4h4v4M17 13v4h-4m-6 0H3v-4" /></svg>
        </button>
      </div>
    </div>
  )
}
