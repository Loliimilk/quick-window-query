import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getNoteTitle, matchesNote } from '../../../features/notes/noteSelectors.js'
import { GRAPH_DOCUMENT_ID } from '../../../features/notes/workspaceStore.js'
import { isLanguageCanvas, isLanguageFolder, isPhrasesFolder, languageForFolder, noteLanguages } from '../../../features/notes/noteLanguages.js'
import MaterialIcon from './MaterialIcon.jsx'
import { ExplorerItem, MoreIcon } from './explorer/ExplorerItem.jsx'
import { ExplorerMenu } from './explorer/ExplorerMenu.jsx'
import { ExplorerToolbar, GraphIcon } from './explorer/ExplorerToolbar.jsx'
import { useExplorerDrag } from './explorer/useExplorerDrag.js'
import { useExplorerMenu } from './explorer/useExplorerMenu.js'
import { useExplorerSelection } from './explorer/useExplorerSelection.js'

const phrasesFolderIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 3h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7l-4 3v-3.4A2 2 0 0 1 2 10V5a2 2 0 0 1 2-2Zm12.5 4.5a2 2 0 0 1 1.5 2v4a2 2 0 0 1-1 1.7V18l-3.5-2.5H10" /></svg>
const importIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v9m-3-3 3 3 3-3M3 12v4h14v-4" /></svg>
const exportIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 12V3M7 6l3-3 3 3M3 12v4h14v-4" /></svg>

export function NotesExplorer({
  notes: allNotes, explorer, activeNoteId, actions,
  onOpen, onOpenBeside, onCloseMobile, onImport, onExport
}) {
  const { t } = useTranslation()
  const { folders, canvases, activeFolderId } = explorer
  const [query, setQuery] = useState('')
  const notes = useMemo(() => allNotes.filter(note => matchesNote(note, query)), [allNotes, query])
  const [expanded, setExpanded] = useState(() => new Set(folders.map(folder => folder.id)))
  const [creating, setCreating] = useState(null)
  const [name, setName] = useState('')
  const [editing, setEditing] = useState(null)
  const importFile = useRef(null)
  const searching = Boolean(query.trim())
  const knownFolders = new Set(folders.map(folder => folder.id))
  const expandFolder = id => setExpanded(current => new Set([...current, id]))
  const {
    listRef, selectedFiles, selectedFolderId, selectedGroup,
    selectFile, markFolder, selectFolder, openFile, openFileBeside
  } = useExplorerSelection(activeNoteId, onOpen, onOpenBeside, actions.selectFolder)
  const { menu, openActions, closeMenu, resetContextRow, preventContextActivation } = useExplorerMenu(selectedGroup)
  const archiveMenuOpen = menu?.kind === 'archive'
  const {
    startDrag, endDrag, dragOver, setDragOver, dragOverFolder, dropInFolder, dragOverNote, dropBeforeNote
  } = useExplorerDrag(actions, expandFolder)

  function openGraph(event) {
    const language = languageForFolder(activeFolderId, folders)
    const id = noteLanguages[language]?.graph ?? GRAPH_DOCUMENT_ID
    if (event.ctrlKey) onOpenBeside(id)
    else onOpen(id)
  }

  function beginCreate(type) {
    setQuery('')
    setCreating(type)
    setName('')
    if (activeFolderId) expandFolder(activeFolderId)
  }

  const finishCreate = event => {
    event.preventDefault()
    const title = name.trim()
    if (!title) return
    if (creating === 'folder') {
      const id = actions.createFolder(title)
      markFolder(id)
      expandFolder(id)
    } else actions.createCanvas(title)
    setCreating(null)
    setName('')
  }
  const finishRename = event => {
    event.preventDefault()
    const title = name.trim()
    if (title) actions.rename(editing.kind, editing.id, title)
    setEditing(null)
  }
  const rename = (kind, item) => {
    if (isLanguageFolder(item.id) || isLanguageCanvas(item.id)) return
    setEditing({ kind, id: item.id })
    setName(item.name)
  }
  const renameOnF2 = (event, kind, item) => { if (event.key === 'F2') rename(kind, item) }
  const toggleFolder = id => setExpanded(current => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const openFolder = id => {
    selectFolder(id)
    expandFolder(id)
  }
  function requestDelete(kind, id) {
    closeMenu()
    actions.requestDelete(kind, id)
  }

  function renderFile(item, kind, depth) {
    return (
      <ExplorerItem
        item={item}
        kind={kind}
        depth={depth}
        active={selectedFolderId === undefined && activeNoteId === item.id}
        selected={selectedFiles?.has(item.id)}
        onOpen={selectFile}
        onOpenBeside={openFileBeside}
        onDragStart={startDrag}
        onDragEnd={endDrag}
        onActions={event => openActions(event, kind, item.id)}
        t={t}
      />
    )
  }

  const actionsMenu = (kind, item) => menu?.kind === kind && menu.id === item.id && (
    <ExplorerMenu anchor={menu.anchor}>
      {menu.fileGroup.length > 1 ? (
        <button type="button" onClick={() => requestDelete('files', menu.fileGroup)}>
          {t('pages.notes.deleteSelection', { count: menu.fileGroup.length })}
        </button>
      ) : (
        <>
          {kind !== 'note' && <button type="button" onClick={() => { closeMenu(); rename(kind, item) }}>{t('pages.notes.renameItem')}</button>}
          <button type="button" onClick={() => requestDelete(kind, item.id)}>{t('pages.notes.deleteItem')}</button>
        </>
      )}
    </ExplorerMenu>
  )

  function renderNameForm(kind, depth, renameId) {
    const isRename = Boolean(renameId)
    const label = t(kind === 'folder' ? 'pages.notes.folderName' : 'pages.notes.canvasName')
    const submit = isRename ? finishRename : finishCreate
    const cancel = () => isRename ? setEditing(null) : setCreating(null)
    return (
      <form
        key={renameId}
        className={isRename && kind === 'folder' ? 'notes-tree-rename' : 'notes-tree-draft'}
        style={depth == null ? undefined : { '--tree-depth': depth }}
        onSubmit={submit}
      >
        <input
          autoFocus
          aria-label={label}
          placeholder={isRename ? undefined : label}
          value={name}
          onChange={event => setName(event.target.value)}
          onKeyDown={event => { if (event.key === 'Escape') cancel() }}
          onBlur={event => name.trim() ? submit(event) : cancel()}
        />
      </form>
    )
  }

  const renderChildren = (parentId, depth = 0, ancestors = new Set()) => {
    const graph = Object.values(noteLanguages).find(language => language.root === parentId)?.graph
    const children = folders.filter(folder => folder.parentId === parentId && !ancestors.has(folder.id))
    const visibleFolders = searching ? children.filter(folder => {
      const matches = folder.name.toLowerCase().includes(query.toLowerCase())
      const hasDescendant = id => folders.some(child => child.parentId === id && (child.name.toLowerCase().includes(query.toLowerCase()) || hasDescendant(child.id)))
        || notes.some(note => note.folderId === id && getNoteTitle(note, t).toLowerCase().includes(query.toLowerCase()))
        || canvases.some(canvas => canvas.folderId === id && (canvas.name || t('pages.notes.canvasDocument')).toLowerCase().includes(query.toLowerCase()))
      return matches || hasDescendant(folder.id)
    }) : children
    return (
      <>
        {visibleFolders.map(folder => {
          const open = searching || expanded.has(folder.id)
          const language = Object.keys(noteLanguages).find(id => noteLanguages[id].root === folder.id)
          const phrases = isPhrasesFolder(folder.id)
          const folderName = language ? t('pages.notes.languageNames.' + language)
            : phrases ? t('pages.notes.phrasesFolder')
              : isLanguageFolder(folder.id) ? t('pages.notes.personalNotesFolder') : folder.name
          return <div key={folder.id} className="notes-tree-folder">
            <div className={`notes-folder-row notes-tree-row ${selectedFolderId === folder.id ? 'is-folder-selected' : ''} ${dragOver === folder.id ? 'is-folder-drop' : ''}`}
              style={{ '--tree-depth': depth }}
              onContextMenu={event => openActions(event, 'folder', folder.id)}
              onDragOver={event => dragOverFolder(event, folder.id)}
              onDragLeave={() => setDragOver(null)}
              onDrop={event => dropInFolder(event, folder.id)}>
              <button type="button" className="notes-folder-chevron" aria-label={`${open ? t('pages.notes.collapseFolder') : t('pages.notes.expandFolder')} ${folderName}`} aria-expanded={open} onClick={() => toggleFolder(folder.id)}><svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4 3 3 3-3" /></svg></button>
              {editing?.kind === 'folder' && editing.id === folder.id ? renderNameForm('folder', null, folder.id) : (
                <button type="button" className="notes-folder-name" title={isLanguageFolder(folder.id) ? undefined : t('pages.notes.renameHint')}
                  aria-current={selectedFolderId === folder.id ? 'location' : undefined}
                  onClick={() => openFolder(folder.id)}
                  onDoubleClick={() => rename('folder', folder)}
                  onKeyDown={event => renameOnF2(event, 'folder', folder)}>
                  {language ? (
                    <span className="notes-language-direction">{language.toUpperCase()} → {noteLanguages[language].targetLanguage.toUpperCase()}</span>
                  ) : phrases ? phrasesFolderIcon : <MaterialIcon kind="folders" />}
                  <span>{folderName}</span>
                </button>
              )}
              {!isLanguageFolder(folder.id) && <button type="button" className="notes-tree-more" aria-label={t('pages.notes.itemActions', { name: folderName })} onClick={event => openActions(event, 'folder', folder.id)}><MoreIcon /></button>}
            </div>
            {actionsMenu('folder', folder)}
            {open && <div className="notes-tree-children" style={{ '--parent-depth': depth }}>{renderChildren(folder.id, depth + 1, new Set([...ancestors, folder.id]))}</div>}
          </div>
        })}
        {graph && !searching && (
          <div className={`notes-file-row notes-tree-row ${selectedFolderId === undefined && activeNoteId === graph ? 'is-active' : ''}`} style={{ '--tree-depth': depth }}>
            <button type="button" className="notes-file-open" onClick={event => event.ctrlKey ? openFileBeside(graph) : openFile(graph)}>
              <span className="notes-tree-icon"><GraphIcon /></span><span className="notes-file-title">{t('pages.notes.graphView')}</span>
            </button>
          </div>
        )}
        {canvases.filter(canvas => canvas.folderId === parentId && (!searching || (canvas.name || t('pages.notes.canvasDocument')).toLowerCase().includes(query.toLowerCase()))).map(canvas => editing?.kind === 'canvas' && editing.id === canvas.id
          ? renderNameForm('canvas', depth, canvas.id)
          : (
            <div key={canvas.id} className="notes-tree-canvas"
              onDoubleClick={() => rename('canvas', canvas)}
              onKeyDown={event => renameOnF2(event, 'canvas', canvas)}
              onContextMenu={event => openActions(event, 'canvas', canvas.id)}>
              {renderFile(canvas, 'canvas', depth)}
              {actionsMenu('canvas', canvas)}
            </div>
          ))}
        {notes.filter(note => (knownFolders.has(note.folderId) ? note.folderId : null) === parentId).map(note => (
          <div
            key={note.id}
            className={`notes-file-dropzone ${dragOver === note.id ? 'is-drag-before' : ''}`}
            onContextMenu={event => openActions(event, 'note', note.id)}
            onDragOver={event => dragOverNote(event, note.id)}
            onDragLeave={() => setDragOver(null)}
            onDrop={event => dropBeforeNote(event, note.id, parentId)}
          >
            {renderFile(note, 'note', depth)}
            {actionsMenu('note', note)}
          </div>
        ))}
        {creating && activeFolderId === parentId && renderNameForm(creating, depth)}
      </>
    )
  }

  return <aside className="notes-explorer" aria-label={t('pages.notes.title')}>
    <ExplorerToolbar
      onCloseMobile={onCloseMobile}
      onCreate={actions.createNote}
      beginCreate={beginCreate}
      onOpenGraph={openGraph}
      query={query}
      setQuery={setQuery}
      t={t}
    />
    <nav
      className="notes-explorer-list"
      ref={listRef}
      aria-label={t('pages.notes.savedItems')}
      onPointerDownCapture={resetContextRow}
      onClickCapture={preventContextActivation}
      onScroll={closeMenu}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      }}
      onDropCapture={event => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.stopPropagation()
        onImport(event.dataTransfer)
      }}
    >
      <div className="notes-root-toolbar">
        <button type="button" className={`notes-root-row ${selectedFolderId === null ? 'is-folder-selected' : ''} ${dragOver === 'root' ? 'is-folder-drop' : ''}`}
          aria-current={selectedFolderId === null ? 'location' : undefined}
          onClick={() => selectFolder(null)}
          onDragOver={event => dragOverFolder(event, 'root')}
          onDragLeave={() => setDragOver(null)}
          onDrop={event => dropInFolder(event, null)}>{t('pages.notes.allNotes')}</button>
        <button
          type="button"
          className="notes-icon-button notes-archive-menu-toggle"
          aria-label={t('pages.notes.archive.actions')}
          title={t('pages.notes.archive.actions')}
          aria-expanded={archiveMenuOpen}
          onClick={event => archiveMenuOpen ? closeMenu() : openActions(event, 'archive')}
        ><MoreIcon /></button>
        <input ref={importFile} type="file" hidden multiple accept=".md,.zip" onChange={event => {
          onImport({ files: Array.from(event.target.files), items: [] })
          event.target.value = ''
        }} />
        {archiveMenuOpen && (
          <ExplorerMenu anchor={menu.anchor} className="notes-archive-menu">
            <button type="button" onClick={() => { closeMenu(); importFile.current.click() }}>
              {importIcon}{t('pages.notes.archive.import')}
            </button>
            <button type="button" onClick={() => { closeMenu(); onExport() }}>
              {exportIcon}{t('pages.notes.archive.export')}
            </button>
          </ExplorerMenu>
        )}
      </div>
      {renderChildren(null)}
      {notes.length === 0 && canvases.length === 0 && folders.length === 0 && <p className="notes-explorer-empty">{query ? t('pages.notes.noSearchResults') : t('pages.notes.emptyDescription')}</p>}
    </nav>
  </aside>
}
