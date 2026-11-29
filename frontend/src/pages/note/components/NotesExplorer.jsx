import { useState } from 'react'
import { NOTE_DRAG_TYPE } from '../../../features/notes/noteConstants.js'
import { getEmptyMarkdownTemplate } from '../../../features/notes/markdownTemplates.js'
import { getNoteTitle } from '../../../features/notes/noteSelectors.js'
import { CANVAS_DOCUMENT_ID } from '../../../features/notes/workspaceStore.js'

function ExplorerItem({
  id,
  title,
  excerpt,
  isActive,
  isPhrase,
  onOpen,
  onOpenBeside,
  onDragStart,
  t
}) {
  return (
    <div
      className={`notes-file-row ${isActive ? 'is-active' : ''}`}
      draggable
      onDragStart={event => onDragStart(event, id)}
    >
      <button type="button" className="notes-file-open" onClick={() => onOpen(id)} title={title}>
        <span className={`notes-file-mark ${isPhrase ? 'is-phrase' : ''}`} aria-hidden="true" />
        <span className="notes-file-copy">
          <span className="notes-file-title">{title}</span>
          {excerpt && <span className="notes-file-excerpt">{excerpt}</span>}
        </span>
      </button>
      <button
        type="button"
        className="notes-open-beside"
        aria-label={t('pages.notes.openBesideNamed', { title })}
        title={t('pages.notes.openBeside')}
        onClick={() => onOpenBeside(id)}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4" width="14" height="12" rx="1.5" /><path d="M10 4v12" /></svg>
      </button>
    </div>
  )
}

export function NotesExplorer({
  notes,
  activeNoteId,
  query,
  setQuery,
  onOpen,
  onOpenBeside,
  onCreate,
  onReorder,
  onOpenCanvas,
  onOpenCanvasBeside,
  t
}) {
  const [draggedNoteId, setDraggedNoteId] = useState(null)
  const [dragOver, setDragOver] = useState(null)

  const renderNote = note => {
    const excerpt = note.phrase
      ? note.translation
      : getEmptyMarkdownTemplate(note.text)
        ? ''
        : note.text?.trim().split('\n')[0]
    const isOver = dragOver?.id === note.id && draggedNoteId !== note.id

    return (
      <div
        key={note.id}
        className={`notes-file-dropzone ${isOver ? `is-drag-${dragOver.placement}` : ''}`}
        onDragOver={event => {
          if (!draggedNoteId || draggedNoteId === note.id) return
          event.preventDefault()
          const bounds = event.currentTarget.getBoundingClientRect()
          setDragOver({ id: note.id, placement: event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after' })
        }}
        onDragLeave={() => {
          if (dragOver?.id === note.id) setDragOver(null)
        }}
        onDrop={event => {
          if (!draggedNoteId || draggedNoteId === note.id) return
          event.preventDefault()
          event.stopPropagation()
          onReorder?.(draggedNoteId, note.id, dragOver?.placement ?? 'before')
          setDraggedNoteId(null)
          setDragOver(null)
        }}
      >
        <ExplorerItem
          id={note.id}
          title={getNoteTitle(note, t)}
          excerpt={excerpt}
          isActive={activeNoteId === note.id}
          isPhrase={Boolean(note.phrase)}
          onOpen={onOpen}
          onOpenBeside={onOpenBeside}
          onDragStart={(event, id) => {
            setDraggedNoteId(id)
            event.dataTransfer.setData(NOTE_DRAG_TYPE, id)
            event.dataTransfer.effectAllowed = 'copyMove'
          }}
          t={t}
        />
      </div>
    )
  }

  return (
    <aside className="notes-explorer" aria-label={t('pages.notes.title')}>
      <div className="notes-explorer-top">
        <div className="notes-explorer-heading">
          <h1>{t('pages.notes.title')}</h1>
          <button
            type="button"
            className="notes-icon-button notes-create-button"
            aria-label={t('pages.notes.newNote')}
            title={t('pages.notes.newNote')}
            onClick={onCreate}
          >
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>
          </button>
        </div>
        <label className="notes-search">
          <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" /></svg>
          <span className="sr-only">{t('pages.notes.search')}</span>
          <input value={query} onChange={event => setQuery(event.target.value)} placeholder={t('pages.notes.search')} />
          {query && (
            <button type="button" aria-label={t('pages.notes.clearSearch')} onClick={() => setQuery('')}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8" /></svg>
            </button>
          )}
        </label>
      </div>

      <nav className="notes-explorer-list" aria-label={t('pages.notes.savedItems')}>
        <div className="notes-explorer-group">
          <div className={`notes-file-row ${activeNoteId === CANVAS_DOCUMENT_ID ? 'is-active' : ''}`}>
            <button type="button" className={`notes-file-open ${activeNoteId === CANVAS_DOCUMENT_ID ? 'is-active' : ''}`} onClick={onOpenCanvas}>
              <svg className="notes-canvas-file-icon" viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="3" width="14" height="14" rx="1.5" /><path d="M8 3v14M3 8h5m0 4h9" /></svg>
              <span className="notes-file-copy"><span className="notes-file-title">{t('pages.notes.canvasDocument')}</span></span>
            </button>
            <button
              type="button"
              className="notes-open-beside"
              aria-label={t('pages.notes.openCanvasBeside')}
              title={t('pages.notes.openCanvasBeside')}
              onClick={onOpenCanvasBeside}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4" width="14" height="12" rx="1.5" /><path d="M10 4v12" /></svg>
            </button>
          </div>
        </div>

        <section className="notes-explorer-group notes-files">
          {notes.map(renderNote)}
        </section>
        {notes.length === 0 && (
          <p className="notes-explorer-empty">
            {query ? t('pages.notes.noSearchResults') : t('pages.notes.emptyDescription')}
          </p>
        )}
      </nav>
    </aside>
  )
}
