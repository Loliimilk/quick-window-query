import { useCallback, useEffect, useRef, useState } from 'react'
import { fitGraphViewport, graphScale } from '../components/graphModel.js'

function svgPointAt(svg, event) {
  const matrix = svg.getScreenCTM()
  if (!matrix) return { x: event.clientX, y: event.clientY }
  const point = svg.createSVGPoint()
  point.x = event.clientX
  point.y = event.clientY
  return point.matrixTransform(matrix.inverse())
}

function zoom(viewport, factor, x = 0, y = 0) {
  const scale = Math.max(graphScale.min, Math.min(graphScale.max, viewport.scale * factor))
  const ratio = scale / viewport.scale
  return { x: x - (x - viewport.x) * ratio, y: y - (y - viewport.y) * ratio, scale }
}

export default function useGraphViewport({ positionedNodes, visibleNodes, labelsKey, layoutKey, draggingNodeId }) {
  const svgRef = useRef(null)
  const panRef = useRef(null)
  const initialFitRef = useRef(false)
  const userViewportRef = useRef(false)
  const [size, setSize] = useState({ width: 1200, height: 800 })
  const [viewport, setViewport] = useState({ x: 0, y: 0, scale: 1 })
  const [panning, setPanning] = useState(false)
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
    if (!initialFitRef.current || userViewportRef.current || draggingNodeId) return undefined
    const timeout = window.setTimeout(() => {
      if (userViewportRef.current || draggingNodeId) return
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
      setViewport(current => zoom(current, factor, point.x - size.width / 2, point.y - size.height / 2))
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
    setViewport(current => zoom(current, factor))
  }
  const resetZoom = () => {
    userViewportRef.current = true
    setViewport({ x: 0, y: 0, scale: 1 })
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
  const movePan = event => {
    const drag = panRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const point = svgPointAt(event.currentTarget, event)
    setViewport({
      ...drag.viewport,
      x: drag.viewport.x + point.x - drag.point.x,
      y: drag.viewport.y + point.y - drag.point.y
    })
  }
  const endPan = event => {
    if (panRef.current?.pointerId !== event.pointerId) return
    panRef.current = null
    setPanning(false)
  }
  const transform = `translate(${size.width / 2 + viewport.x} ${size.height / 2 + viewport.y}) scale(${viewport.scale})`

  function graphPoint(event) {
    const point = svgPointAt(svgRef.current, event)
    return {
      x: (point.x - size.width / 2 - viewport.x) / viewport.scale,
      y: (point.y - size.height / 2 - viewport.y) / viewport.scale
    }
  }

  return {
    svgRef, size, viewport, transform, panning, graphPoint, startPan, movePan, endPan,
    fitGraph, zoomBy, resetZoom, userViewportRef
  }
}
