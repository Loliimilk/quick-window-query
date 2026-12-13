import { useEffect, useRef, useState } from 'react'
import { getNoteTitle } from '../../../features/notes/noteSelectors.js'
import { CANVAS_DOCUMENT_ID, DEFAULT_CANVAS_ID, GRAPH_DOCUMENT_ID } from '../../../features/notes/workspaceStore.js'
import { isLanguageCanvas, languageForFolder, languageForGraph, noteLanguages } from '../../../features/notes/noteLanguages.js'
import CanvasView from './CanvasView.jsx'
import GraphView from './GraphView.jsx'
import NoteEditor from './NoteEditor.jsx'
import { LanguageReview } from './LanguageReview.jsx'

export function WorkspacePane({
  paneKey,
  pane,
  notes,
  canvases,
  canvasDocuments,
  folders,
  setCanvasFor,
  workspace,
  onSetActivePane,
  onOpenDocument,
  onOpenBeside,
  onCloseDocument,
  onClosePane,
  onDeleteNote,
  onUpdateNote,
  onCreateNote,
  t
}) {
  const activeId = pane?.activeId
  const [canvasModes, setCanvasModes] = useState({})
  const activeNote = notes.find(note => note.id === activeId)
  const activeCanvas = canvasDocuments.find(item => item.id === activeId)
  const activeLanguage = languageForGraph(activeId)
    ?? languageForFolder((activeNote ?? activeCanvas)?.folderId, folders)
  const scopedNotes = activeLanguage ? notes.filter(note => languageForFolder(note.folderId, folders) === activeLanguage) : notes
  const scopedCanvases = activeLanguage
    ? canvasDocuments.filter(canvas => languageForFolder(canvas.folderId, folders) === activeLanguage)
    : canvasDocuments
  const mainCanvasId = noteLanguages[activeLanguage]?.canvas ?? DEFAULT_CANVAS_ID
  const showCanvasModes = isLanguageCanvas(activeId)
  const canvasMode = canvasModes[activeId] ?? 'review'
  const openFromPane = (id, beside) => {
    if (beside) onOpenBeside(id, paneKey)
    else onOpenDocument(id, paneKey)
  }
  const siblingPane = paneKey === 'primary' ? workspace.secondary : workspace.primary
  const siblingNote = notes.find(note => note.id === siblingPane?.activeId)

  return (
    <section
      className={`notes-workspace-pane ${workspace.activePane === paneKey ? 'is-focused' : ''}`}
      aria-label={paneKey === 'primary' ? t('pages.notes.primaryPane') : t('pages.notes.secondaryPane')}
      onPointerDown={() => onSetActivePane(paneKey)}
    >
      <header className="notes-pane-tabbar">
        <div className="notes-pane-tabs" role="tablist" aria-label={t('pages.notes.openDocuments')}>
          {(pane?.tabs ?? []).map(docId => {
            const canvasDocument = canvasDocuments.find(item => item.id === docId)
            const isCanvas = Boolean(canvasDocument)
            const graphLanguage = languageForGraph(docId)
            const isGraph = docId === GRAPH_DOCUMENT_ID || graphLanguage
            const note = isCanvas ? null : notes.find(item => item.id === docId)
            const label = graphLanguage ? t('pages.notes.languageGraph', { language: t('pages.notes.languageNames.' + graphLanguage) })
              : isGraph ? t('pages.notes.graphView')
                : isLanguageCanvas(docId) ? t('pages.notes.languageCanvas', { language: t('pages.notes.languageNames.' + languageForFolder(canvasDocument?.folderId, folders)) })
                  : canvasDocument ? (canvasDocument.name || t('pages.notes.canvasDocument')) : note ? getNoteTitle(note, t) : t('pages.notes.untitled')

            return (
              <div key={docId} className={`notes-document-tab ${activeId === docId ? 'is-active' : ''}`}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeId === docId}
                  onClick={event => openFromPane(docId, event.ctrlKey)}
                  title={label}
                >
                  <span>{label}</span>
                </button>
                <button
                  type="button"
                  className="notes-tab-close"
                  aria-label={t('pages.notes.closeDocument', { title: label })}
                  title={t('pages.notes.closeTab')}
                  onClick={() => onCloseDocument(docId, paneKey)}
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8" /></svg>
                </button>
              </div>
            )
          })}
          <button
            type="button"
            className="notes-tab-add"
            aria-label={t('pages.notes.newNote')}
            title={t('pages.notes.newNote')}
            onClick={() => {
              const id = onCreateNote('')
              if (id) onOpenDocument(id, paneKey)
            }}
          >
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>
          </button>
        </div>
        <div className="notes-pane-actions">
          {activeNote && (
            <button
              type="button"
              className="notes-document-delete"
              aria-label={t('pages.notes.deleteButton')}
              title={t('pages.notes.deleteButton')}
              onClick={() => onDeleteNote(activeNote.id)}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 6h11M8 6V4h4v2m2 0-.6 10H6.6L6 6m3 3v4m2-4v4" /></svg>
            </button>
          )}
          {paneKey === 'primary' && !workspace.secondary && !canvasDocuments.some(item => item.id === activeId) && (
            <button type="button" className="notes-open-beside-action" onClick={() => onOpenBeside(mainCanvasId, 'primary')}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4" width="14" height="12" rx="1.5" /><path d="M10 4v12" /></svg>
              <span>{t('pages.notes.openCanvasBeside')}</span>
            </button>
          )}
          {paneKey === 'secondary' && (
            <button type="button" className="notes-pane-close" aria-label={t('pages.notes.closePane')} title={t('pages.notes.closePane')} onClick={onClosePane}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8" /></svg>
            </button>
          )}
        </div>
      </header>

      <div className="notes-pane-content" onFocusCapture={() => onSetActivePane(paneKey)}>
        {activeId === GRAPH_DOCUMENT_ID || languageForGraph(activeId) ? (
          <GraphView
            key={activeId}
            notes={scopedNotes}
            canvasDocuments={scopedCanvases}
            canvases={canvases}
            onOpenDocument={openFromPane}
            automaticTopics={Boolean(languageForGraph(activeId))}
            t={t}
          />
        ) : canvasDocuments.some(item => item.id === activeId) ? (
          <div className="notes-language-canvas">
            {showCanvasModes && (
              <div className="notes-canvas-toolbar notes-language-modes">
                {['review', 'board'].map(mode => (
                  <button
                    key={mode}
                    type="button"
                    className={`notes-tool-button ${canvasMode === mode ? 'is-active' : ''}`}
                    aria-pressed={canvasMode === mode}
                    onClick={() => setCanvasModes(current => ({ ...current, [activeId]: mode }))}
                  >{t('pages.notes.languageCanvasModes.' + mode)}</button>
                ))}
              </div>
            )}
            {showCanvasModes && canvasMode === 'review' ? (
              <LanguageReview notes={scopedNotes} onOpen={openFromPane} t={t} />
            ) : (
          <CanvasView
            key={activeId}
            canvas={canvases[activeId] ?? { nodes: [], edges: [], viewport: { x: 0, y: 0, scale: 1 } }}
            setCanvas={update => setCanvasFor(activeId, update)}
            notes={activeId === CANVAS_DOCUMENT_ID ? notes : scopedNotes}
            onOpenNote={id => onOpenBeside(id, paneKey)}
            t={t}
            isSplit={Boolean(workspace.secondary)}
            selectedNoteId={siblingNote?.id ?? null}
          />
            )}
          </div>
        ) : activeNote ? (
          <NoteEditor
            key={`${paneKey}-${activeNote.id}`}
            note={activeNote}
            notes={scopedNotes}
            canvasDocuments={scopedCanvases}
            onUpdateNote={onUpdateNote}
            onOpenNote={openFromPane}
            t={t}
          />
        ) : (
          <div className="notes-workspace-empty">
            <p>{t('pages.notes.emptyWorkspace')}</p>
            <button type="button" onClick={() => onOpenDocument(DEFAULT_CANVAS_ID, paneKey)}>{t('pages.notes.openCanvas')}</button>
          </div>
        )}
      </div>
    </section>
  )
}

export function SplitDivider({ ratio, onChange }) {
  const dragRef = useRef(null)
  const [isStacked, setIsStacked] = useState(() => window.matchMedia('(max-width: 780px)').matches)

  useEffect(() => {
    const media = window.matchMedia('(max-width: 780px)')
    const update = event => setIsStacked(event.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  const updateFromPointer = event => {
    if (!dragRef.current) return
    const { startX, startY, width, height, ratio: startRatio, mobile } = dragRef.current
    const delta = mobile
      ? (event.clientY - startY) / height
      : (event.clientX - startX) / width
    onChange(Math.max(0.25, Math.min(0.75, startRatio + delta)))
  }
  const stopDragging = event => {
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  return (
    <div
      className="notes-split-divider"
      role="separator"
      aria-orientation={isStacked ? 'horizontal' : 'vertical'}
      aria-valuemin={25}
      aria-valuemax={75}
      aria-valuenow={Math.round(ratio * 100)}
      tabIndex={0}
      onPointerDown={event => {
        const bounds = event.currentTarget.parentElement.getBoundingClientRect()
        const mobile = window.matchMedia('(max-width: 780px)').matches
        dragRef.current = {
          startX: event.clientX,
          startY: event.clientY,
          width: bounds.width,
          height: bounds.height,
          ratio,
          mobile
        }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={updateFromPointer}
      onPointerUp={stopDragging}
      onPointerCancel={stopDragging}
      onLostPointerCapture={() => { dragRef.current = null }}
      onKeyDown={event => {
        const mobile = isStacked
        const decrease = mobile ? 'ArrowUp' : 'ArrowLeft'
        const increase = mobile ? 'ArrowDown' : 'ArrowRight'
        if (event.key === decrease) {
          event.preventDefault()
          onChange(Math.max(0.25, ratio - 0.05))
        }
        if (event.key === increase) {
          event.preventDefault()
          onChange(Math.min(0.75, ratio + 0.05))
        }
      }}
    />
  )
}
