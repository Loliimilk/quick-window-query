import { useEffect, useEffectEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCanvas } from '../../features/notes/useCanvas.js'
import { emptyCanvas, readCanvases } from '../../features/notes/canvasStore.js'
import { createCanvasDocument, createFolder, readExplorer } from '../../features/notes/explorerStore.js'
import { saveNotesSnapshot } from '../../features/notes/notesArchive.js'
import { isLanguageCanvas, languageForFolder, personalNoteDestination } from '../../features/notes/noteLanguages.js'
import { useNotesImport } from './hooks/useNotesImport.js'
import { useNotesDeletion } from './hooks/useNotesDeletion.js'
import { useWorkspace } from './hooks/useWorkspace.js'
import { NotesExplorer } from './components/NotesExplorer.jsx'
import { NotesImportDialog } from './components/NotesImportDialog.jsx'
import { NotesDeleteDialog } from './components/NotesDeleteDialog.jsx'
import { SplitDivider, WorkspacePane } from './components/WorkspacePane.jsx'
import './styles/note.css'
import './styles/explorer.css'
import './styles/workspace.css'
import './styles/editor.css'
import './styles/markdown.css'
import './styles/markdownMenu.css'
import './styles/links.css'
import './styles/canvas.css'
import './styles/graph.css'
import './styles/responsive.css'

function readLayout() {
  try {
    const canvases = readCanvases()
    return { canvases, explorer: readExplorer(canvases) }
  } catch {
    return null
  }
}

function NotePage(props) {
  const { t } = useTranslation()
  const [initial, setInitial] = useState(readLayout)
  if (!initial) {
    return (
      <div role="alert" className="notes-save-error">
        {t('pages.notes.layoutReadError')}
        <button type="button" onClick={() => setInitial(readLayout())}>{t('pages.notes.retryRead')}</button>
      </div>
    )
  }
  return <Notebook {...props} initial={initial} />
}

function Notebook({
  initial,
  layoutDraft,
  onLayoutDraft,
  notes = [],
  saveError = false,
  onRetrySave,
  onImportNotes,
  initialNoteId = null,
  onCreateNote,
  onUpdateNote,
  onReorderNote
}) {
  const { t } = useTranslation()
  const { canvases, setCanvases, explorer, setExplorer, acceptSnapshot, flush } = useCanvas(initial, layoutDraft, onLayoutDraft)
  const {
    workspace, setWorkspaceState, splitRatio, setSplitRatio,
    mobileExplorerOpen, setMobileExplorerOpen,
    openDocument, openBeside, closeDocument, closeSecondaryPane, setActivePane
  } = useWorkspace(notes, initialNoteId, explorer, setExplorer)

  function applySnapshot(next) {
    try {
      saveNotesSnapshot(next)
    } catch {
      return false
    }
    onImportNotes(next.notes)
    acceptSnapshot(next)
    if (next.workspace) setWorkspaceState(next.workspace)
    return true
  }

  const state = { notes, explorer, canvases, workspace }
  const archive = useNotesImport(state, applySnapshot)
  const deletion = useNotesDeletion(state, applySnapshot)

  const setCanvasFor = (id, update) => setCanvases(current => ({
    ...current,
    [id]: typeof update === 'function' ? update(current[id] ?? emptyCanvas()) : update
  }))

  const createNoteHere = (text = '', title = '') =>
    onCreateNote?.(text, title, personalNoteDestination(explorer.activeFolderId))

  function createNote() {
    const id = createNoteHere()
    if (id) openDocument(id)
  }

  const handleKeyDown = useEffectEvent(event => {
    if (event.target.closest?.('dialog[open]')) return
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n') {
      event.preventDefault()
      createNote()
    }
    if (event.key === 'Escape') setMobileExplorerOpen(false)
  })

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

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
  function updateEntry(collection, id, patch) {
    setExplorer(current => ({
      ...current,
      [collection]: current[collection].map(item => item.id === id ? { ...item, ...patch } : item)
    }))
  }

  function moveNote(id, folderId) {
    const note = notes.find(item => item.id === id)
    if (!note || (note.sourceLanguage && languageForFolder(folderId, explorer.folders) !== note.sourceLanguage)) return false
    onUpdateNote?.(id, { folderId })
    return true
  }

  const fileActions = {
    createNote,
    createFolder: createFolderHere,
    createCanvas: createCanvasHere,
    selectFolder: id => setExplorer(current => ({ ...current, activeFolderId: id })),
    rename: (kind, id, name) => updateEntry(kind === 'folder' ? 'folders' : 'canvases', id, { name }),
    moveNote,
    moveCanvas: (id, folderId) => {
      if (!isLanguageCanvas(id)) updateEntry('canvases', id, { folderId })
    },
    reorder: onReorderNote,
    requestDelete: deletion.requestDelete
  }

  const paneProps = {
    notes, canvases, workspace, setCanvasFor, t,
    canvasDocuments: explorer.canvases,
    folders: explorer.folders,
    onSetActivePane: setActivePane,
    onOpenDocument: openDocument,
    onOpenBeside: openBeside,
    onCloseDocument: closeDocument,
    onClosePane: closeSecondaryPane,
    onDeleteNote: id => deletion.requestDelete('note', id),
    onUpdateNote,
    onCreateNote: createNoteHere
  }

  return (
    <div className={`pages notes-page ${mobileExplorerOpen ? 'is-explorer-open' : ''} ${workspace.secondary ? 'has-split' : ''}`}>
      <NotesExplorer
        notes={notes}
        explorer={explorer}
        activeNoteId={workspace[workspace.activePane]?.activeId}
        actions={fileActions}
        onOpen={openDocument}
        onOpenBeside={openBeside}
        onCloseMobile={() => setMobileExplorerOpen(false)}
        onImport={archive.prepareImport}
        onExport={archive.downloadNotes}
      />
      {archive.dialog && <NotesImportDialog {...archive.dialog} t={t} />}
      {deletion.dialog && <NotesDeleteDialog key={deletion.dialogKey} {...deletion.dialog} t={t} />}
      <main className="notes-workspace">
        {(layoutDraft || saveError) && (
          <div className="notes-save-error" role="alert">
            {saveError && <span>{t('pages.notes.notSaved')} </span>}
            {layoutDraft && <span>{t('pages.notes.layoutSaveError')}</span>}
            <button type="button" onClick={() => {
              if (saveError) onRetrySave()
              if (layoutDraft) flush()
            }}>{t('pages.notes.retrySave')}</button>
          </div>
        )}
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
          <WorkspacePane {...paneProps} paneKey="primary" pane={workspace.primary} />
          {workspace.secondary && (
            <>
              <SplitDivider ratio={splitRatio} onChange={setSplitRatio} />
              <WorkspacePane {...paneProps} paneKey="secondary" pane={workspace.secondary} />
            </>
          )}
        </div>
      </main>
    </div>
  )
}

export default NotePage
