import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCanvas } from '../../features/notes/useCanvas.js'
import { emptyCanvas, removeNoteFromCanvas } from '../../features/notes/canvasStore.js'
import { createCanvasDocument, createFolder, readExplorer, writeExplorer } from '../../features/notes/explorerStore.js'
import { getNoteTitle, matchesNote } from '../../features/notes/noteSelectors.js'
import { exportNotes, planNotesImport, readNotesDrop, saveNotesImport } from '../../features/notes/notesArchive.js'
import {
  CANVAS_DOCUMENT_ID,
  GRAPH_DOCUMENT_ID,
  normalizeWorkspace,
  readWorkspace,
  writeWorkspace,
  updatePane,
  removeDocumentFromPane,
  removeDocumentFromWorkspace
} from '../../features/notes/workspaceStore.js'
import { NotesExplorer } from './components/NotesExplorer.jsx'
import { NotesImportDialog } from './components/NotesImportDialog.jsx'
import { NotesDeleteDialog } from './components/NotesDeleteDialog.jsx'
import { SplitDivider, WorkspacePane } from './components/WorkspacePane.jsx'
import './styles/note.css'
import './styles/explorer.css'
import './styles/workspace.css'
import './styles/editor.css'
import './styles/canvas.css'
import './styles/graph.css'
import './styles/responsive.css'

function NotePage({
  notes = [],
  saveError = false,
  onRetrySave,
  onImportNotes,
  initialNoteId = null,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
  onReorderNote
}) {
  const { t } = useTranslation()
  const [canvases, setCanvases, acceptImportedCanvases] = useCanvas()
  const [explorer, setExplorer] = useState(() => readExplorer())
  const canvasIds = useMemo(() => explorer.canvases.map(item => item.id), [explorer.canvases])
  const [workspaceState, setWorkspaceState] = useState(() => readWorkspace(notes, initialNoteId, canvasIds))
  const workspace = useMemo(() => normalizeWorkspace(workspaceState, notes, null, canvasIds), [workspaceState, notes, canvasIds])
  const [splitRatio, setSplitRatio] = useState(0.5)
  const [query, setQuery] = useState('')
  const [mobileExplorerOpen, setMobileExplorerOpen] = useState(false)
  const [importInput, setImportInput] = useState(null)
  const [archiveError, setArchiveError] = useState(null)
  const [deleteRequest, setDeleteRequest] = useState(null)
  const readingImport = useRef(false)
  const importPreview = useMemo(() => {
    if (!importInput) return null
    try {
      return planNotesImport(importInput, notes, explorer, canvases)
    } catch {
      return null
    }
  }, [importInput, notes, explorer, canvases])

  const prepareImport = async data => {
    if (readingImport.current || importInput) return
    readingImport.current = true
    setArchiveError(null)
    try {
      setImportInput(await readNotesDrop(data))
    } catch {
      setArchiveError('invalid')
    } finally {
      readingImport.current = false
    }
  }

  const confirmImport = () => {
    if (!importPreview) return
    const { next } = importPreview
    try {
      saveNotesImport(next)
    } catch {
      setArchiveError('saveFailed')
      return
    }
    onImportNotes(next.notes)
    setExplorer(next.explorer)
    acceptImportedCanvases(next.canvases)
    setImportInput(null)
    setArchiveError(null)
  }

  const downloadNotes = () => {
    try {
      const archive = exportNotes(notes, explorer, canvases)
      const url = URL.createObjectURL(new Blob([archive], { type: 'application/zip' }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'QwQ Notes.zip'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      setArchiveError('exportFailed')
    }
  }

  useEffect(() => {
    writeWorkspace(workspace, notes, canvasIds)
  }, [workspace, notes, canvasIds])

  useEffect(() => { writeExplorer(explorer) }, [explorer])

  const setCanvasFor = (id, update) => setCanvases(current => ({
    ...current,
    [id]: typeof update === 'function' ? update(current[id] ?? emptyCanvas()) : update
  }))

  const openDocument = (documentId, paneKey = null) => {
    setWorkspaceState(current => updatePane(current, paneKey ?? current.activePane, documentId))
    const document = notes.find(note => note.id === documentId)
      ?? explorer.canvases.find(canvas => canvas.id === documentId)
    if (document) setExplorer(current => ({ ...current, activeFolderId: document.folderId ?? null }))
    setMobileExplorerOpen(false)
  }

  const openBeside = (documentId, sourcePane = workspace.activePane) => {
    const targetPane = sourcePane === 'primary' ? 'secondary' : 'primary'
    setWorkspaceState(current => updatePane(current, targetPane, documentId))
    const document = notes.find(note => note.id === documentId)
      ?? explorer.canvases.find(canvas => canvas.id === documentId)
    if (document) setExplorer(current => ({ ...current, activeFolderId: document.folderId ?? null }))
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
    const id = onCreateNote?.('', '', explorer.activeFolderId)
    if (id) openDocument(id)
  }

  const deleteNote = id => {
    if (onDeleteNote?.(id) !== true) return
    setCanvases(current => Object.fromEntries(Object.entries(current)
      .map(([canvasId, value]) => [canvasId, removeNoteFromCanvas(value, id)])))
    setWorkspaceState(current => removeDocumentFromWorkspace(current, id))
  }

  useEffect(() => {
    const handleKeyDown = event => {
      if (event.target.closest?.('dialog[open]')) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n') {
        event.preventDefault()
        const id = onCreateNote?.('', '', explorer.activeFolderId)
        if (id) {
          setWorkspaceState(current => updatePane(current, current.activePane, id))
          setMobileExplorerOpen(false)
        }
      }
      if (event.key === 'Escape') setMobileExplorerOpen(false)
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onCreateNote, explorer.activeFolderId])

  const filteredNotes = useMemo(() => notes.filter(note => matchesNote(note, query)), [notes, query])
  const activeDocumentId = workspace[workspace.activePane]?.activeId
  const createFolderHere = name => {
    const folder = createFolder(name, explorer.activeFolderId)
    setExplorer(current => ({ ...current, folders: [...current.folders, folder], activeFolderId: folder.id }))
    return folder.id
  }
  const createCanvasHere = name => {
    const document = createCanvasDocument(name, explorer.activeFolderId)
    setExplorer(current => ({ ...current, canvases: [...current.canvases, document] }))
    setCanvases(current => ({ ...current, [document.id]: emptyCanvas() }))
    openDocument(document.id)
  }
  const folderHasItems = id => explorer.folders.some(item => item.parentId === id)
    || explorer.canvases.some(item => item.folderId === id)
    || notes.some(item => item.folderId === id)

  const deleteFolder = id => {
    const folder = explorer.folders.find(item => item.id === id)
    if (!folder || folderHasItems(id)) return
    setExplorer(current => ({
      ...current,
      folders: current.folders.filter(item => item.id !== id),
      activeFolderId: current.activeFolderId === id ? folder.parentId : current.activeFolderId
    }))
  }
  const deleteCanvas = id => {
    if (id === CANVAS_DOCUMENT_ID || !explorer.canvases.some(item => item.id === id)) return
    setExplorer(current => ({ ...current, canvases: current.canvases.filter(item => item.id !== id) }))
    setCanvases(current => Object.fromEntries(Object.entries(current).filter(([canvasId]) => canvasId !== id)))
    setWorkspaceState(current => removeDocumentFromWorkspace(current, id))
  }
  const requestNoteDelete = id => {
    const note = notes.find(item => item.id === id)
    if (note) setDeleteRequest({ kind: 'note', id, name: getNoteTitle(note, t) })
  }
  const requestFolderDelete = id => {
    const folder = explorer.folders.find(item => item.id === id)
    if (folder) setDeleteRequest({ kind: 'folder', id, name: folder.name })
  }
  const requestCanvasDelete = id => {
    const canvas = explorer.canvases.find(item => item.id === id)
    if (canvas && id !== CANVAS_DOCUMENT_ID) setDeleteRequest({ kind: 'canvas', id, name: canvas.name })
  }
  const confirmDelete = () => {
    const { kind, id } = deleteRequest
    if (kind === 'folder') deleteFolder(id)
    if (kind === 'canvas') deleteCanvas(id)
    if (kind === 'note') deleteNote(id)
    setDeleteRequest(null)
  }
  const blockedDelete = deleteRequest?.kind === 'folder' && folderHasItems(deleteRequest.id)
  const createNoteHere = (text = '', title = '') => onCreateNote?.(text, title, explorer.activeFolderId)
  return (
    <div className={`pages notes-page ${mobileExplorerOpen ? 'is-explorer-open' : ''} ${workspace.secondary ? 'has-split' : ''}`}>
      <NotesExplorer
        onImport={prepareImport}
        onExport={downloadNotes}
        notes={filteredNotes}
        folders={explorer.folders}
        canvases={explorer.canvases}
        activeFolderId={explorer.activeFolderId}
        activeNoteId={activeDocumentId}
        query={query}
        setQuery={setQuery}
        onOpen={openDocument}
        onOpenBeside={openBeside}
        onOpenGraph={() => openDocument(GRAPH_DOCUMENT_ID)}
        onCreate={createNote}
        onCreateFolder={createFolderHere}
        onCreateCanvas={createCanvasHere}
        onSelectFolder={id => setExplorer(current => ({ ...current, activeFolderId: id }))}
        onRenameFolder={(id, name) => setExplorer(current => ({ ...current, folders: current.folders.map(folder => folder.id === id ? { ...folder, name } : folder) }))}
        onRenameCanvas={(id, name) => setExplorer(current => ({ ...current, canvases: current.canvases.map(canvas => canvas.id === id ? { ...canvas, name } : canvas) }))}
        onMoveNote={(id, folderId) => onUpdateNote?.(id, { folderId })}
        onMoveCanvas={(id, folderId) => setExplorer(current => ({ ...current, canvases: current.canvases.map(canvas => canvas.id === id ? { ...canvas, folderId } : canvas) }))}
        onDeleteFolder={requestFolderDelete}
        onDeleteCanvas={requestCanvasDelete}
        onDeleteNote={requestNoteDelete}
        onReorder={onReorderNote}
        onCloseMobile={() => setMobileExplorerOpen(false)}
        t={t}
      />

      {(importInput || archiveError) && (
        <NotesImportDialog
          plan={importPreview}
          error={archiveError ?? (importInput && !importPreview ? 'invalid' : null)}
          onCancel={() => { setImportInput(null); setArchiveError(null) }}
          onConfirm={confirmImport}
          t={t}
        />
      )}
      {deleteRequest && (
        <NotesDeleteDialog
          title={blockedDelete ? deleteRequest.name : t('pages.notes.deleteNamed', { name: deleteRequest.name })}
          message={t(blockedDelete ? 'pages.notes.folderNotEmpty' : 'pages.notes.deleteWarning.' + deleteRequest.kind)}
          onClose={() => setDeleteRequest(null)}
          onConfirm={blockedDelete ? null : confirmDelete}
          t={t}
        />
      )}
      <main className="notes-workspace">
        {saveError && <div className="notes-save-error" role="alert"><span>{t('pages.notes.notSaved')}</span><button type="button" onClick={onRetrySave}>{t('pages.notes.retrySave')}</button></div>}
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
            canvases={canvases}
            canvasDocuments={explorer.canvases}
            setCanvasFor={setCanvasFor}
            workspace={workspace}
            onSetActivePane={paneKey => setWorkspaceState(current => ({ ...current, activePane: paneKey }))}
            onOpenDocument={openDocument}
            onOpenBeside={openBeside}
            onCloseDocument={closeDocument}
            onClosePane={closeSecondaryPane}
            onDeleteNote={requestNoteDelete}
            onUpdateNote={onUpdateNote}
            onCreateNote={createNoteHere}
            t={t}
          />
          {workspace.secondary && (
            <>
              <SplitDivider ratio={splitRatio} onChange={setSplitRatio} />
              <WorkspacePane
                paneKey="secondary"
                pane={workspace.secondary}
                notes={notes}
                canvases={canvases}
                canvasDocuments={explorer.canvases}
                setCanvasFor={setCanvasFor}
                workspace={workspace}
                onSetActivePane={paneKey => setWorkspaceState(current => ({ ...current, activePane: paneKey }))}
                onOpenDocument={openDocument}
                onOpenBeside={openBeside}
                onCloseDocument={closeDocument}
                onClosePane={closeSecondaryPane}
                onDeleteNote={requestNoteDelete}
                onUpdateNote={onUpdateNote}
                onCreateNote={createNoteHere}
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
