import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { NOTE_DRAG_TYPE } from '../../../features/notes/noteConstants.js'
import { getNoteTitle } from '../../../features/notes/noteSelectors.js'
import { CANVAS_DOCUMENT_ID } from '../../../features/notes/workspaceStore.js'
import { isLanguageCanvas, isLanguageFolder, isPhrasesFolder, noteLanguages } from '../../../features/notes/noteLanguages.js'

const folderIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 5.5h5l1.8 2h8.2v8.5h-15z" /></svg>
const canvasIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="3" width="14" height="14" rx="1.5" /><path d="M8 3v14M3 8h5m0 4h9" /></svg>
const noteIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 2.5h7l3 3v12H5zM12 2.5v3h3" /></svg>
const phraseIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 4h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H8l-4 3v-3.3A2 2 0 0 1 3 12V6a2 2 0 0 1 2-2Z" /></svg>
const phrasesFolderIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 3h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7l-4 3v-3.4A2 2 0 0 1 2 10V5a2 2 0 0 1 2-2Zm12.5 4.5a2 2 0 0 1 1.5 2v4a2 2 0 0 1-1 1.7V18l-3.5-2.5H10" /></svg>
const graphIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 6 7.5 2.8M6 14l7.5-2.8" /><circle cx="4" cy="5.5" r="2" /><circle cx="4" cy="14.5" r="2" /><circle cx="16" cy="10" r="2" /></svg>
const moreIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="4" cy="10" r="1" /><circle cx="10" cy="10" r="1" /><circle cx="16" cy="10" r="1" /></svg>
const collapseIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12.5 4-6 6 6 6" /></svg>
const importIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v9m-3-3 3 3 3-3M3 12v4h14v-4" /></svg>
const exportIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 12V3M7 6l3-3 3 3M3 12v4h14v-4" /></svg>

function ExplorerMenu({ anchor, children, className = '' }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const menu = ref.current
    const row = anchor.getBoundingClientRect()
    const { width, height } = menu.getBoundingClientRect()
    const below = row.bottom + 4
    menu.style.left = Math.max(8, Math.min(row.right - width, window.innerWidth - width - 8)) + 'px'
    menu.style.top = Math.max(8, below + height <= window.innerHeight - 8 ? below : row.top - height - 4) + 'px'
  }, [anchor])

  return createPortal(
    <div ref={ref} className={`notes-tree-menu notes-tree-menu-floating ${className}`}>{children}</div>,
    document.body
  )
}

function ExplorerItem({ item, kind, depth, active, selected, onOpen, onOpenBeside, onDragStart, onDragEnd, onActions, t }) {
  const selectable = !isLanguageCanvas(item.id)
  const title = isLanguageCanvas(item.id) ? t('pages.notes.mainCanvas')
    : kind === 'canvas' && item.id === CANVAS_DOCUMENT_ID && !item.name
    ? t('pages.notes.canvasDocument')
    : item.name ?? getNoteTitle(item, t)
  return (
    <div className={`notes-file-row notes-tree-row ${active ? 'is-active' : ''} ${selected ? 'is-file-selected' : ''}`} data-selectable-file={selectable ? item.id : undefined} style={{ '--tree-depth': depth }} draggable={selectable} onDragStart={event => onDragStart(event, item.id, kind)} onDragEnd={onDragEnd}>
      <button type="button" className="notes-file-open" title={title} aria-current={active ? 'page' : undefined} aria-pressed={selected ? true : undefined} onClick={event => onOpen(item.id, event)}>
        <span className={`notes-tree-icon ${item.phrase ? 'notes-phrase-icon' : ''}`}>{kind === 'canvas' ? canvasIcon : item.phrase ? phraseIcon : noteIcon}</span>
        <span className="notes-file-title">{title}</span>
      </button>
      <button type="button" className="notes-open-beside" aria-label={t('pages.notes.openBesideNamed', { title })} title={t('pages.notes.openBeside')} onClick={() => onOpenBeside(item.id)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4" width="14" height="12" rx="1.5" /><path d="M10 4v12" /></svg>
      </button>
      {onActions && <button type="button" className="notes-tree-more" aria-label={t('pages.notes.itemActions', { name: title })} onClick={onActions}>{moreIcon}</button>}
    </div>
  )
}

export function NotesExplorer({ notes, folders, canvases, activeFolderId, activeNoteId, query, setQuery, onOpen, onOpenBeside, onOpenGraph, onCreate, onCreateFolder, onCreateCanvas, onSelectFolder, onRenameFolder, onRenameCanvas, onMoveNote, onMoveCanvas, onDeleteFolder, onDeleteCanvas, onDeleteNote, onDeleteFiles, onReorder, onCloseMobile, onImport, onExport, t }) {
  const [expanded, setExpanded] = useState(() => new Set(folders.map(folder => folder.id)))
  const [creating, setCreating] = useState(null)
  const [name, setName] = useState('')
  const [editing, setEditing] = useState(null)
  const [draggedNoteId, setDraggedNoteId] = useState(null)
  const [draggedCanvasId, setDraggedCanvasId] = useState(null)
  const [dragOver, setDragOver] = useState(null)
  const [menu, setMenu] = useState(null)
  const importFile = useRef(null)
  const contextRow = useRef(null)
  const listRef = useRef(null)
  const rangeAnchor = useRef(null)
  const [selectedFiles, setSelectedFiles] = useState(null)
  const archiveMenuOpen = menu?.kind === 'archive'
  const [folderSelection, setFolderSelection] = useState({ id: undefined, documentId: activeNoteId })
  const searching = Boolean(query.trim())
  const knownFolders = new Set(folders.map(folder => folder.id))
  const selectedFolderId = folderSelection.documentId === activeNoteId ? folderSelection.id : undefined

  const visibleFileIds = () => Array.from(listRef.current.querySelectorAll('[data-selectable-file]'), row => row.dataset.selectableFile)
  const selectFile = (id, event) => {
    if (!isLanguageCanvas(id) && (event.ctrlKey || event.shiftKey)) {
      const visible = visibleFileIds()
      if (event.shiftKey) {
        const anchor = visible.includes(rangeAnchor.current) ? rangeAnchor.current : activeNoteId
        const first = visible.indexOf(anchor)
        const last = visible.indexOf(id)
        const range = first < 0 ? [id] : visible.slice(Math.min(first, last), Math.max(first, last) + 1)
        if (first < 0) rangeAnchor.current = id
        setSelectedFiles(current => new Set(event.ctrlKey ? [...(current ?? []), ...range] : range))
      } else {
        const previous = rangeAnchor.current === activeNoteId ? activeNoteId : null
        rangeAnchor.current = id
        setSelectedFiles(current => {
          const next = new Set(current ?? (previous ? [previous] : []))
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }
      return
    }
    rangeAnchor.current = isLanguageCanvas(id) ? null : id
    setSelectedFiles(null)
    openFile(id)
  }
  const openFile = id => { setFolderSelection({ id: undefined, documentId: id }); onOpen(id) }
  const openFileBeside = id => { setFolderSelection({ id: undefined, documentId: id }); onOpenBeside(id) }
  const selectFolder = id => {
    rangeAnchor.current = null
    setSelectedFiles(null)
    setFolderSelection({ id, documentId: activeNoteId })
    onSelectFolder(id)
  }
  const openActions = (event, kind, id) => {
    event.preventDefault()
    event.stopPropagation()
    if (isLanguageFolder(id) || isLanguageCanvas(id)) return
    const anchor = event.currentTarget.closest('.notes-tree-row, .notes-root-toolbar')
      ?? event.currentTarget.querySelector('.notes-tree-row')
    if (!anchor) return
    const isContextClick = event.type === 'contextmenu'
    if (isContextClick) contextRow.current = anchor
    const fileGroup = (kind === 'note' || kind === 'canvas') && selectedFiles?.has(id)
      ? visibleFileIds().filter(fileId => selectedFiles.has(fileId))
      : []
    setMenu(current => current?.kind === kind && current.id === id
      ? null
      : { kind, id, anchor, fileGroup })
  }

  const preventContextActivation = event => {
    const row = contextRow.current
    if (event.button !== 0 || (row?.contains(event.target) && event.detail !== 0)) {
      event.preventDefault()
      event.stopPropagation()
      contextRow.current = null
    }
  }

  useEffect(() => {
    if (!menu) return undefined
    const close = event => {
      // Let the contextmenu handler toggle the item without first clearing its state.
      if (event.button === 2 && event.target.closest?.('.notes-tree-row')) return
      if (!event.target.closest?.('.notes-tree-menu, .notes-tree-more, .notes-archive-menu-toggle')) setMenu(null)
    }
    const escape = event => { if (event.key === 'Escape') setMenu(null) }
    const resize = () => setMenu(null)
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', escape)
    window.addEventListener('resize', resize)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', escape)
      window.removeEventListener('resize', resize)
    }
  }, [menu])

  const beginCreate = type => { setQuery(''); setCreating(type); setName(''); setExpanded(current => new Set([...current, activeFolderId].filter(Boolean))) }
  const finishCreate = event => {
    event.preventDefault()
    const title = name.trim()
    if (!title) return
    if (creating === 'folder') {
      const id = onCreateFolder(title)
      setFolderSelection({ id, documentId: activeNoteId })
      setExpanded(current => new Set([...current, id, activeFolderId].filter(Boolean)))
    } else onCreateCanvas(title)
    setCreating(null)
    setName('')
  }
  const finishRename = event => {
    event.preventDefault()
    const title = name.trim()
    if (title) {
      if (editing.kind === 'folder') onRenameFolder(editing.id, title)
      else onRenameCanvas(editing.id, title)
    }
    setEditing(null)
  }
  const rename = (kind, item) => {
    if (isLanguageFolder(item.id) || isLanguageCanvas(item.id)) return
    setEditing({ kind, id: item.id }); setName(item.name)
  }
  const cancelRename = event => { if (event.key === 'Escape') setEditing(null) }
  const renameOnF2 = (event, kind, item) => { if (event.key === 'F2') rename(kind, item) }
  const toggleFolder = id => setExpanded(current => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const openFolder = id => {
    selectFolder(id)
    setExpanded(current => new Set([...current, id]))
  }
  const startDrag = (event, kind, id) => {
    setDraggedNoteId(kind === 'note' ? id : null)
    setDraggedCanvasId(kind === 'canvas' ? id : null)
    event.dataTransfer.setData(kind === 'note' ? NOTE_DRAG_TYPE : 'text/plain', id)
    event.dataTransfer.effectAllowed = kind === 'note' ? 'copyMove' : 'move'
  }
  const endDrag = () => { setDraggedNoteId(null); setDraggedCanvasId(null); setDragOver(null) }
  const dragOverFolder = (event, id) => {
    if (!draggedNoteId && !draggedCanvasId) return
    event.preventDefault()
    setDragOver(id)
  }
  const dropInFolder = (event, id) => {
    if (!draggedNoteId && !draggedCanvasId) return
    event.preventDefault()
    if (draggedNoteId) onMoveNote(draggedNoteId, id)
    else onMoveCanvas(draggedCanvasId, id)
    endDrag()
    if (id) setExpanded(current => new Set([...current, id]))
  }
  const dragOverNote = (event, id) => {
    if (!draggedNoteId || draggedNoteId === id) return
    event.preventDefault()
    setDragOver(id)
  }
  const dropBeforeNote = (event, noteId, folderId) => {
    if (!draggedNoteId || draggedNoteId === noteId) return
    event.preventDefault()
    if (onMoveNote(draggedNoteId, folderId) !== false) onReorder?.(draggedNoteId, noteId)
    endDrag()
  }
  const requestDelete = (kind, id) => {
    setMenu(null)
    if (kind === 'folder') onDeleteFolder(id)
    if (kind === 'canvas') onDeleteCanvas(id)
    if (kind === 'note') onDeleteNote(id)
  }
  const actionsMenu = (kind, item) => menu?.kind === kind && menu.id === item.id && (
    <ExplorerMenu anchor={menu.anchor}>
      {menu.fileGroup.length > 1 ? (
        <button type="button" onClick={() => { setMenu(null); onDeleteFiles(menu.fileGroup) }}>
          {t('pages.notes.deleteSelection', { count: menu.fileGroup.length })}
        </button>
      ) : (
        <>
          {kind !== 'note' && <button type="button" onClick={() => { setMenu(null); rename(kind, item) }}>{t('pages.notes.renameItem')}</button>}
          <button type="button" onClick={() => requestDelete(kind, item.id)}>{t('pages.notes.deleteItem')}</button>
        </>
      )}
    </ExplorerMenu>
  )

  const renderDraft = folderId => creating && activeFolderId === folderId && (
    <form className="notes-tree-draft" onSubmit={finishCreate} style={{ '--tree-depth': folderId ? (folderDepth(folderId) + 1) : 0 }}>
      <input autoFocus aria-label={creating === 'folder' ? t('pages.notes.folderName') : t('pages.notes.canvasName')} placeholder={creating === 'folder' ? t('pages.notes.folderName') : t('pages.notes.canvasName')} value={name} onChange={event => setName(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') setCreating(null) }} onBlur={event => { if (name.trim()) finishCreate(event); else setCreating(null) }} />
    </form>
  )
  const folderDepth = id => {
    let depth = 0
    let current = folders.find(folder => folder.id === id)
    const seen = new Set()
    while (current?.parentId && !seen.has(current.id)) {
      seen.add(current.id)
      depth += 1
      current = folders.find(folder => folder.id === current.parentId)
    }
    return depth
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
            <div className={`notes-folder-row notes-tree-row ${selectedFolderId === folder.id ? 'is-folder-selected' : ''} ${dragOver === folder.id ? 'is-folder-drop' : ''}`} style={{ '--tree-depth': depth }} onContextMenu={event => openActions(event, 'folder', folder.id)} onDragOver={event => dragOverFolder(event, folder.id)} onDragLeave={() => setDragOver(null)} onDrop={event => dropInFolder(event, folder.id)}>
              <button type="button" className="notes-folder-chevron" aria-label={`${open ? t('pages.notes.collapseFolder') : t('pages.notes.expandFolder')} ${folderName}`} aria-expanded={open} onClick={() => toggleFolder(folder.id)}><svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4 3 3 3-3" /></svg></button>
              {editing?.kind === 'folder' && editing.id === folder.id ? <form className="notes-tree-rename" onSubmit={finishRename}><input autoFocus value={name} onChange={event => setName(event.target.value)} onKeyDown={cancelRename} onBlur={finishRename} aria-label={t('pages.notes.folderName')} /></form> : (
                <button type="button" className="notes-folder-name" title={isLanguageFolder(folder.id) ? undefined : t('pages.notes.renameHint')} aria-current={selectedFolderId === folder.id ? 'location' : undefined} onClick={() => openFolder(folder.id)} onDoubleClick={() => rename('folder', folder)} onKeyDown={event => renameOnF2(event, 'folder', folder)}>
                  {language ? (
                    <span className="notes-language-direction">{language.toUpperCase()} → {noteLanguages[language].targetLanguage.toUpperCase()}</span>
                  ) : phrases ? phrasesFolderIcon : folderIcon}
                  <span>{folderName}</span>
                </button>
              )}
              {!isLanguageFolder(folder.id) && <button type="button" className="notes-tree-more" aria-label={t('pages.notes.itemActions', { name: folderName })} onClick={event => openActions(event, 'folder', folder.id)}>{moreIcon}</button>}
            </div>
            {actionsMenu('folder', folder)}
            {open && <div className="notes-tree-children" style={{ '--parent-depth': depth }}>{renderChildren(folder.id, depth + 1, new Set([...ancestors, folder.id]))}</div>}
          </div>
        })}
        {graph && !searching && (
          <div className={`notes-file-row notes-tree-row ${selectedFolderId === undefined && activeNoteId === graph ? 'is-active' : ''}`} style={{ '--tree-depth': depth }}>
            <button type="button" className="notes-file-open" onClick={event => event.ctrlKey ? openFileBeside(graph) : openFile(graph)}>
              <span className="notes-tree-icon">{graphIcon}</span><span className="notes-file-title">{t('pages.notes.graphView')}</span>
            </button>
          </div>
        )}
        {canvases.filter(canvas => canvas.folderId === parentId && (!searching || (canvas.name || t('pages.notes.canvasDocument')).toLowerCase().includes(query.toLowerCase()))).map(canvas => editing?.kind === 'canvas' && editing.id === canvas.id
          ? <form key={canvas.id} className="notes-tree-draft" style={{ '--tree-depth': depth }} onSubmit={finishRename}><input autoFocus value={name} onChange={event => setName(event.target.value)} onBlur={finishRename} onKeyDown={cancelRename} aria-label={t('pages.notes.canvasName')} /></form>
          : <div key={canvas.id} className="notes-tree-canvas" onDoubleClick={() => rename('canvas', canvas)} onKeyDown={event => renameOnF2(event, 'canvas', canvas)} onContextMenu={event => openActions(event, 'canvas', canvas.id)}><ExplorerItem item={canvas} kind="canvas" depth={depth} active={selectedFolderId === undefined && activeNoteId === canvas.id} selected={selectedFiles?.has(canvas.id)} onOpen={selectFile} onOpenBeside={openFileBeside} onDragStart={(event, id) => startDrag(event, 'canvas', id)} onDragEnd={endDrag} onActions={event => openActions(event, 'canvas', canvas.id)} t={t} />{actionsMenu('canvas', canvas)}</div>)}
        {notes.filter(note => (knownFolders.has(note.folderId) ? note.folderId : null) === parentId).map(note => (
          <div
            key={note.id}
            className={`notes-file-dropzone ${dragOver === note.id ? 'is-drag-before' : ''}`}
            onContextMenu={event => openActions(event, 'note', note.id)}
            onDragOver={event => dragOverNote(event, note.id)}
            onDragLeave={() => setDragOver(null)}
            onDrop={event => dropBeforeNote(event, note.id, parentId)}
          >
            <ExplorerItem item={note} kind="note" depth={depth} active={selectedFolderId === undefined && activeNoteId === note.id} selected={selectedFiles?.has(note.id)} onOpen={selectFile} onOpenBeside={openFileBeside} onDragStart={(event, id) => startDrag(event, 'note', id)} onDragEnd={endDrag} onActions={event => openActions(event, 'note', note.id)} t={t} />
            {actionsMenu('note', note)}
          </div>
        ))}
        {renderDraft(parentId)}
      </>
    )
  }

  return <aside className="notes-explorer" aria-label={t('pages.notes.title')}>
    <div className="notes-explorer-top">
      <div className="notes-explorer-heading"><div className="notes-explorer-title-group">
        <button type="button" className="notes-icon-button notes-mobile-close-button" aria-label={t('pages.notes.hideNotes')} title={t('pages.notes.hideNotes')} onClick={onCloseMobile}>{collapseIcon}</button>
        <h1>{t('pages.notes.title')}</h1>
      </div><div className="notes-explorer-actions">
        <button type="button" className="notes-icon-button" aria-label={t('pages.notes.newNote')} title={t('pages.notes.newNote')} onClick={onCreate}>{noteIcon}</button>
        <button type="button" className="notes-icon-button" aria-label={t('pages.notes.newFolder')} title={t('pages.notes.newFolder')} onClick={() => beginCreate('folder')}>{folderIcon}</button>
        <button type="button" className="notes-icon-button" aria-label={t('pages.notes.newCanvas')} title={t('pages.notes.newCanvas')} onClick={() => beginCreate('canvas')}>{canvasIcon}</button>
        <button type="button" className="notes-icon-button" aria-label={t('pages.notes.openGraph')} title={t('pages.notes.openGraph')} onClick={onOpenGraph}>{graphIcon}</button>
      </div></div>
      <label className="notes-search"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" /></svg><span className="sr-only">{t('pages.notes.search')}</span><input value={query} onChange={event => setQuery(event.target.value)} placeholder={t('pages.notes.search')} />{query && <button type="button" aria-label={t('pages.notes.clearSearch')} onClick={() => setQuery('')}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8" /></svg></button>}</label>
    </div>
    <nav
      className="notes-explorer-list"
      ref={listRef}
      aria-label={t('pages.notes.savedItems')}
      onPointerDownCapture={() => { contextRow.current = null }}
      onClickCapture={preventContextActivation}
      onScroll={() => setMenu(null)}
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
        <button type="button" className={`notes-root-row ${selectedFolderId === null ? 'is-folder-selected' : ''} ${dragOver === 'root' ? 'is-folder-drop' : ''}`} aria-current={selectedFolderId === null ? 'location' : undefined} onClick={() => selectFolder(null)} onDragOver={event => dragOverFolder(event, 'root')} onDragLeave={() => setDragOver(null)} onDrop={event => dropInFolder(event, null)}>{t('pages.notes.allNotes')}</button>
        <button
          type="button"
          className="notes-icon-button notes-archive-menu-toggle"
          aria-label={t('pages.notes.archive.actions')}
          title={t('pages.notes.archive.actions')}
          aria-expanded={archiveMenuOpen}
          onClick={event => archiveMenuOpen ? setMenu(null) : openActions(event, 'archive')}
        >{moreIcon}</button>
        <input ref={importFile} type="file" hidden multiple accept=".md,.zip" onChange={event => {
          onImport({ files: Array.from(event.target.files), items: [] })
          event.target.value = ''
        }} />
        {archiveMenuOpen && (
          <ExplorerMenu anchor={menu.anchor} className="notes-archive-menu">
            <button type="button" onClick={() => { setMenu(null); importFile.current.click() }}>
              {importIcon}{t('pages.notes.archive.import')}
            </button>
            <button type="button" onClick={() => { setMenu(null); onExport() }}>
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
