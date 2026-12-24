import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createGraphSprings, resolveGraphCollisions, stepGraphPhysics } from '../components/graphModel.js'
import useGraphViewport from './useGraphViewport.js'

function markNodeDragMovement(nodeDrag, event) {
  if (!nodeDrag.moved && Math.hypot(event.clientX - nodeDrag.screenX, event.clientY - nodeDrag.screenY) >= 4) {
    nodeDrag.moved = true
  }
}

function isStale(drag, layoutKey, viewport, size) {
  return drag.layoutKey !== layoutKey
    || drag.viewport.x !== viewport.x || drag.viewport.y !== viewport.y
    || drag.viewport.scale !== viewport.scale
    || drag.size.width !== size.width || drag.size.height !== size.height
}

function applyDragTarget(simulation) {
  if (!simulation.dragTargetDirty) return
  const point = simulation.positions.get(simulation.nodeId)
  if (point) simulation.positions.set(point.id, { ...point, ...simulation.dragTarget })
  simulation.dragTargetDirty = false
}

export default function useGraphMotion({ positionedNodes, edges, settings, layoutKey, labelsKey }) {
  const nodeDragRef = useRef(null)
  const physicsRef = useRef(null)
  const suppressNextOpenRef = useRef(false)
  const [draggingNodeId, setDraggingNodeId] = useState(null)
  const [physicsActive, setPhysicsActive] = useState(false)
  const [nodeOffsets, setNodeOffsets] = useState(() => new Map())
  const basePositionsById = useMemo(() => new Map(positionedNodes.map(node => [node.id, node])), [positionedNodes])
  const visibleNodes = useMemo(() => positionedNodes.map(node => {
    const offset = nodeOffsets.get(node.id)
    return offset ? { ...node, x: node.x + offset.x, y: node.y + offset.y } : node
  }), [nodeOffsets, positionedNodes])
  const positionsById = useMemo(() => new Map(visibleNodes.map(node => [node.id, node])), [visibleNodes])
  const navigation = useGraphViewport({ positionedNodes, visibleNodes, labelsKey, layoutKey, draggingNodeId })
  const { graphPoint, size, viewport, userViewportRef, movePan, endPan } = navigation

  function resetLayout() {
    setNodeOffsets(new Map())
    userViewportRef.current = false
  }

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
      applyDragTarget(simulation)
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
    if (!isStale(simulation, layoutKey, viewport, size)) return
    if (nodeDragRef.current) nodeDragRef.current.invalid = true
    if (simulation.frameId != null) window.cancelAnimationFrame(simulation.frameId)
    physicsRef.current = null
    setNodeOffsets(new Map([...simulation.startOffsets].filter(([id]) => basePositionsById.has(id))))
    setPhysicsActive(false)
  }, [basePositionsById, layoutKey, size, viewport])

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
      applyDragTarget(simulation)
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

  const startNodeDrag = (event, nodeId) => {
    if (event.button !== 0) return
    const baseNode = basePositionsById.get(nodeId)
    const visibleNode = positionsById.get(nodeId)
    if (!baseNode || !visibleNode) return
    const point = graphPoint(event)
    const startOffsets = new Map(nodeOffsets)
    const centerTarget = visibleNodes.reduce((center, node) => ({
      x: center.x + node.x / visibleNodes.length,
      y: center.y + node.y / visibleNodes.length
    }), { x: 0, y: 0 })
    const startPositions = new Map(visibleNodes.map(node => [node.id, { ...node }]))
    physicsRef.current = {
      nodeId,
      positions: startPositions,
      linkSprings: createGraphSprings(visibleNodes, edges, settings),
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
    const point = graphPoint(event)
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
      if (isStale(nodeDrag, layoutKey, viewport, size) || !basePositionsById.has(nodeDrag.nodeId)) {
        nodeDrag.invalid = true
        cancelGraphPhysics(true, nodeDrag.startOffsets)
        return
      }
      if (!nodeDrag.moved) return
      userViewportRef.current = true
      updateDragTarget(nodeDrag, event)
      return
    }
    movePan(event)
  }
  const endPointer = event => {
    const nodeDrag = nodeDragRef.current
    if (nodeDrag?.pointerId === event.pointerId) {
      if (event.type === 'pointerup') markNodeDragMovement(nodeDrag, event)
      const dragIsStale = nodeDrag.invalid || isStale(nodeDrag, layoutKey, viewport, size) || !basePositionsById.has(nodeDrag.nodeId)
      if (event.type === 'pointerup' && !dragIsStale && nodeDrag.moved) {
        userViewportRef.current = true
        updateDragTarget(nodeDrag, event)
      }
      finishNodeDrag(event, { rollback: dragIsStale || event.type === 'pointercancel' })
    }
    endPan(event)
  }

  return {
    ...navigation, resetLayout, visibleNodes, positionsById, draggingNodeId, physicsActive,
    startNodeDrag, movePointer, endPointer, finishNodeDrag, suppressNextOpenRef
  }
}
