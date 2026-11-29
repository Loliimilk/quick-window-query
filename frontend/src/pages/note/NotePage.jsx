import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCanvas } from '../../features/notes/useCanvas.js'
import { removeNoteFromCanvas } from '../../features/notes/canvasStore.js'
import { matchesNote } from '../../features/notes/noteSelectors.js'
import {
  CANVAS_DOCUMENT_ID,
  normalizeWorkspace,
  readWorkspace,
  writeWorkspace,
  updatePane,
  removeDocumentFromPane,
  removeDocumentFromWorkspace
} from '../../features/notes/workspaceStore.js'
import { NotesExplorer } from './components/NotesExplorer.jsx'
import { SplitDivider, WorkspacePane } from './components/WorkspacePane.jsx'
import './styles/note.css'
import './styles/explorer.css'
import './styles/workspace.css'
import './styles/editor.css'
import './styles/canvas.css'
import './styles/responsive.css'

function NotePage({
  notes = [],
  saveError = false,
  initialNoteId = null,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
  onReorderNote
}) {
  const { t } = useTranslation()
  const [canvas, setCanvas] = useCanvas()
  const [workspaceState, setWorkspaceState] = useState(() => readWorkspace(notes, initialNoteId))
  const workspace = useMemo(() => normalizeWorkspace(workspaceState, notes), [workspaceState, notes])
  const [splitRatio, setSplitRatio] = useState(0.5)
  const [query, setQuery] = useState('')
  const [mobileExplorerOpen, setMobileExplorerOpen] = useState(false)

  useEffect(() => {
    writeWorkspace(workspace, notes)
  }, [workspace, notes])

  const openDocument = (documentId, paneKey = null) => {
    setWorkspaceState(current => updatePane(current, paneKey ?? current.activePane, documentId))
    setMobileExplorerOpen(false)
  }

  const openBeside = (documentId, sourcePane = workspace.activePane) => {
    const targetPane = sourcePane === 'primary' ? 'secondary' : 'primary'
    setWorkspaceState(current => updatePane(current, targetPane, documentId))
    setMobileExplorerOpen(false)
  }

  const closeDocument = (documentId, paneKey) => {
    setWorkspaceState(current => {
      const pane = removeDocumentFromPane(current[paneKey], documentId)
      if (paneKey === 'secondary' && !pane?.tabs.length) {
        return { ...current, secondary: null, activePane: 'primary' }
      }
      if (paneKey === 'primary' && !pane?.tabs.length) {
        return {
          ...current,
          primary: { tabs: [CANVAS_DOCUMENT_ID], activeId: CANVAS_DOCUMENT_ID }
        }
      }
      return { ...current, [paneKey]: pane }
    })
  }

  const closeSecondaryPane = () => {
    setWorkspaceState(current => ({ ...current, secondary: null, activePane: 'primary' }))
  }

  const createNote = () => {
    const id = onCreateNote?.('')
    if (id) openDocument(id)
  }

  const createNoteBeside = id => {
    if (id) openBeside(id)
  }

  const deleteNote = id => {
    const note = notes.find(item => item.id === id)
    if (!note || !window.confirm(t('pages.notes.deleteConfirm'))) return
    setCanvas(current => removeNoteFromCanvas(current, id))
    setWorkspaceState(current => removeDocumentFromWorkspace(current, id))
    onDeleteNote?.(id)
  }

  useEffect(() => {
    const handleKeyDown = event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n') {
        event.preventDefault()
        const id = onCreateNote?.('')
        if (id) {
          setWorkspaceState(current => updatePane(current, current.activePane, id))
          setMobileExplorerOpen(false)
        }
      }
      if (event.key === 'Escape') setMobileExplorerOpen(false)
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onCreateNote, setWorkspaceState])

  const filteredNotes = useMemo(() => notes.filter(note => matchesNote(note, query)), [notes, query])
  const activeDocumentId = workspace[workspace.activePane]?.activeId
  return (
    <div className={`pages notes-page ${mobileExplorerOpen ? 'is-explorer-open' : ''} ${workspace.secondary ? 'has-split' : ''}`}>
      <NotesExplorer
        notes={filteredNotes}
        activeNoteId={activeDocumentId}
        query={query}
        setQuery={setQuery}
        onOpen={openDocument}
        onOpenBeside={createNoteBeside}
        onCreate={createNote}
        onReorder={onReorderNote}
        onOpenCanvas={() => openDocument(CANVAS_DOCUMENT_ID)}
        onOpenCanvasBeside={() => openBeside(CANVAS_DOCUMENT_ID)}
        t={t}
      />

      <main className="notes-workspace">
        {saveError && <div className="notes-save-error" role="alert">{t('pages.notes.saveError')}</div>}
        <button
          type="button"
          className="notes-mobile-list-button"
          aria-label={t('pages.notes.showNotes')}
          aria-expanded={mobileExplorerOpen}
          onClick={() => setMobileExplorerOpen(open => !open)}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14" /></svg>
        </button>
      <div
        className={`notes-workspace-panes ${workspace.secondary ? 'is-split' : ''}`}
        style={{
          '--split-primary': splitRatio + 'fr',
          '--split-secondary': (1 - splitRatio) + 'fr'
        }}
      >
          <WorkspacePane
            paneKey="primary"
            pane={workspace.primary}
            notes={notes}
            canvas={canvas}
            setCanvas={setCanvas}
            workspace={workspace}
            onSetActivePane={paneKey => setWorkspaceState(current => ({ ...current, activePane: paneKey }))}
            onOpenDocument={openDocument}
            onOpenBeside={openBeside}
            onCloseDocument={closeDocument}
            onClosePane={closeSecondaryPane}
            onDeleteNote={deleteNote}
            onUpdateNote={onUpdateNote}
            onCreateNote={onCreateNote}
            t={t}
          />
          {workspace.secondary && (
            <>
              <SplitDivider ratio={splitRatio} onChange={setSplitRatio} />
              <WorkspacePane
                paneKey="secondary"
                pane={workspace.secondary}
                notes={notes}
                canvas={canvas}
                setCanvas={setCanvas}
                workspace={workspace}
                onSetActivePane={paneKey => setWorkspaceState(current => ({ ...current, activePane: paneKey }))}
                onOpenDocument={openDocument}
                onOpenBeside={openBeside}
                onCloseDocument={closeDocument}
                onClosePane={closeSecondaryPane}
                onDeleteNote={deleteNote}
                onUpdateNote={onUpdateNote}
                onCreateNote={onCreateNote}
                t={t}
              />
            </>
          )}
        </div>
      </main>
    </div>
  )
}

export default NotePage
