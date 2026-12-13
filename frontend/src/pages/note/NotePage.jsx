import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCanvas } from '../../features/notes/useCanvas.js'
import { emptyCanvas, removeNoteFromCanvas } from '../../features/notes/canvasStore.js'
import { createCanvasDocument, createFolder, readExplorer, writeExplorer } from '../../features/notes/explorerStore.js'
import { getNoteTitle, matchesNote } from '../../features/notes/noteSelectors.js'
import { exportNotes, planNotesImport, readNotesDrop, saveNotesSnapshot } from '../../features/notes/notesArchive.js'
import { planFileDeletion, planFolderDeletion } from '../../features/notes/folderDeletion.js'
import { isLanguageCanvas, isLanguageFolder, languageForFolder, languageForGraph, noteLanguages, personalNoteDestination } from '../../features/notes/noteLanguages.js'
import {
  DEFAULT_CANVAS_ID,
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
      return planNotesImport(importInput, notes, explorer, canvases, explorer.activeFolderId)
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
      saveNotesSnapshot(next)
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
    const graphLanguage = languageForGraph(documentId)
    if (document || graphLanguage) setExplorer(current => ({
      ...current, activeFolderId: document?.folderId ?? noteLanguages[graphLanguage]?.root ?? null
    }))
    setMobileExplorerOpen(false)
  }

  const openBeside = (documentId, sourcePane = workspace.activePane) => {
    const targetPane = sourcePane === 'primary' ? 'secondary' : 'primary'
    openDocument(documentId, targetPane)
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
          primary: { tabs: [DEFAULT_CANVAS_ID], activeId: DEFAULT_CANVAS_ID }
        }
      }
      return { ...current, [paneKey]: pane }
    })
  }

  const closeSecondaryPane = () => {
    setWorkspaceState(current => ({ ...current, secondary: null, activePane: 'primary' }))
  }

  const createNote = () => {
    const id = onCreateNote?.('', '', personalNoteDestination(explorer.activeFolderId))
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
        const id = onCreateNote?.('', '', personalNoteDestination(explorer.activeFolderId))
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
  const deleteCanvas = id => {
    if (isLanguageCanvas(id) || !explorer.canvases.some(item => item.id === id)) return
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
    if (folder && !isLanguageFolder(id)) setDeleteRequest({ kind: 'folder', id, name: folder.name })
  }
  const requestCanvasDelete = id => {
    const canvas = explorer.canvases.find(item => item.id === id)
    if (canvas && !isLanguageCanvas(id)) setDeleteRequest({ kind: 'canvas', id, name: canvas.name || t('pages.notes.canvasDocument') })
  }
  const deletionState = { notes, explorer, canvases, workspace }
  const folderDeletion = deleteRequest?.kind === 'folder' ? planFolderDeletion(deleteRequest.id, deletionState) : null
  const fileDeletion = deleteRequest?.kind === 'files' ? planFileDeletion(deleteRequest.ids, deletionState) : null
  const hasFolderContents = folderDeletion && Object.values(folderDeletion.counts).some(count => count > 0)
  const confirmDelete = () => {
    const { kind, id } = deleteRequest
    if (kind === 'folder' || kind === 'files') {
      const batch = folderDeletion ?? fileDeletion
      if (!batch || (fileDeletion && !fileDeletion.count)) return
      try {
        saveNotesSnapshot(batch)
      } catch {
        setDeleteRequest(current => ({ ...current, error: true }))
        return
      }
      onImportNotes(batch.notes)
      setExplorer(batch.explorer)
      acceptImportedCanvases(batch.canvases)
      setWorkspaceState(batch.workspace)
    }
    if (kind === 'canvas') deleteCanvas(id)
    if (kind === 'note') deleteNote(id)
    setDeleteRequest(null)
  }
  const createNoteHere = (text = '', title = '') => onCreateNote?.(text, title, personalNoteDestination(explorer.activeFolderId))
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
        onOpenGraph={event => {
          const language = languageForFolder(explorer.activeFolderId, explorer.folders)
          const id = noteLanguages[language]?.graph ?? GRAPH_DOCUMENT_ID
          if (event.ctrlKey) openBeside(id)
          else openDocument(id)
        }}
        onCreate={createNote}
        onCreateFolder={createFolderHere}
        onCreateCanvas={createCanvasHere}
        onSelectFolder={id => setExplorer(current => ({ ...current, activeFolderId: id }))}
        onRenameFolder={(id, name) => setExplorer(current => ({ ...current, folders: current.folders.map(folder => folder.id === id ? { ...folder, name } : folder) }))}
        onRenameCanvas={(id, name) => setExplorer(current => ({ ...current, canvases: current.canvases.map(canvas => canvas.id === id ? { ...canvas, name } : canvas) }))}
        onMoveNote={(id, folderId) => {
          const note = notes.find(item => item.id === id)
          if (!note || (note.sourceLanguage && languageForFolder(folderId, explorer.folders) !== note.sourceLanguage)) return false
          onUpdateNote?.(id, { folderId })
          return true
        }}
        onMoveCanvas={(id, folderId) => {
          if (isLanguageCanvas(id)) return
          setExplorer(current => ({ ...current, canvases: current.canvases.map(canvas => canvas.id === id ? { ...canvas, folderId } : canvas) }))
        }}
        onDeleteFolder={requestFolderDelete}
        onDeleteCanvas={requestCanvasDelete}
        onDeleteNote={requestNoteDelete}
        onDeleteFiles={ids => setDeleteRequest({ kind: 'files', ids })}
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
          key={deleteRequest.id ?? 'files'}
          title={fileDeletion ? t('pages.notes.deleteSelected') : t('pages.notes.deleteNamed', { name: deleteRequest.name })}
          message={fileDeletion
            ? t('pages.notes.deleteWarning.files', { count: fileDeletion.count })
            : hasFolderContents
            ? t('pages.notes.deleteWarning.folderContents')
            : t('pages.notes.deleteWarning.' + deleteRequest.kind)}
          delay={folderDeletion || fileDeletion ? 3000 : 0}
          error={deleteRequest.error ? t('pages.notes.deleteFailed') : null}
          onClose={() => setDeleteRequest(null)}
          onConfirm={(deleteRequest.kind === 'folder' && !folderDeletion) || fileDeletion?.count === 0 ? null : confirmDelete}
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
            folders={explorer.folders}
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
                folders={explorer.folders}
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
