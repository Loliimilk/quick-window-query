import { useDeferredValue, useId, useMemo, useState } from 'react'
import { createGraphModel, layoutGraph } from './graphModel.js'
import useGraphMotion from '../hooks/useGraphMotion.js'
import ZoomControls from './ZoomControls.jsx'
import GraphSettings from './GraphSettings.jsx'

const defaultGraphSettings = {
  search: '', orphans: true, nodeSize: 1, linkThickness: 1,
  center: 0.009, charge: 90, linkStrength: 0.018, linkDistance: 110
}

function compactGraphLabel(label) {
  const characters = Array.from(label)
  return characters.length > 36 ? `${characters.slice(0, 35).join('').trimEnd()}…` : label
}

export default function GraphView({ notes, canvasDocuments, canvases, onOpenDocument, automaticTopics, t }) {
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
  const layoutKey = useMemo(() => JSON.stringify([
    graph.nodes.map(node => node.id),
    graph.edges.map(edge => edge.id),
    settings.center, settings.charge, settings.linkStrength, settings.linkDistance
  ]), [graph, settings.center, settings.charge, settings.linkStrength, settings.linkDistance])
  const labelsKey = useMemo(() => JSON.stringify(
    graph.nodes.map(node => [node.id, compactGraphLabel(node.label)])
  ), [graph.nodes])
  // Layout depends on IDs and edges; title edits only need fresh labels and bounds.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const positionedNodes = useMemo(() => layoutGraph(graph.nodes, graph.edges, settings), [layoutKey])
  const {
    svgRef, size, viewport, transform, panning, zoomBy, resetZoom, fitGraph,
    visibleNodes, positionsById, resetLayout, draggingNodeId, physicsActive,
    startPan, startNodeDrag, movePointer, endPointer, finishNodeDrag, suppressNextOpenRef
  } = useGraphMotion({ positionedNodes, edges: graph.edges, settings, layoutKey, labelsKey })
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
  const topicPosition = positionsById.get(selectedTopic)

  function changeSetting(key, value) {
    if (key !== 'nodeSize' && key !== 'linkThickness') resetLayout()
    saveSettings({ ...settings, [key]: value })
  }

  function openNode(node, event) {
    if (node.kind === 'topic') changeTopic(node.id)
    else onOpenDocument(node.id, event.ctrlKey)
  }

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
        onReset={() => { resetLayout(); saveSettings({ ...defaultGraphSettings }) }} t={t} />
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
                  openNode(document, event)
                }}
                onKeyDown={event => {
                  if (event.key !== 'Enter' && event.key !== ' ') return
                  event.preventDefault()
                  openNode(document, event)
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
      <ZoomControls className="notes-graph-controls" label={t('pages.notes.graphView')}
        scale={viewport.scale} onZoom={zoomBy} onReset={resetZoom} onFit={fitGraph} t={t} />
    </div>
  )
}
