import { getNoteTitle } from '../../../../features/notes/noteSelectors.js'
import { CANVAS_DOCUMENT_ID } from '../../../../features/notes/workspaceStore.js'
import { isLanguageCanvas } from '../../../../features/notes/noteLanguages.js'
import MaterialIcon from '../MaterialIcon.jsx'

const phraseIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 4h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H8l-4 3v-3.3A2 2 0 0 1 3 12V6a2 2 0 0 1 2-2Z" /></svg>
export const MoreIcon = () => <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="4" cy="10" r="1" /><circle cx="10" cy="10" r="1" /><circle cx="16" cy="10" r="1" /></svg>

export function ExplorerItem({ item, kind, depth, active, selected, onOpen, onOpenBeside, onDragStart, onDragEnd, onActions, t }) {
  const selectable = !isLanguageCanvas(item.id)
  const title = isLanguageCanvas(item.id) ? t('pages.notes.mainCanvas')
    : kind === 'canvas' && item.id === CANVAS_DOCUMENT_ID && !item.name
    ? t('pages.notes.canvasDocument')
    : item.name ?? getNoteTitle(item, t)
  return (
    <div className={`notes-file-row notes-tree-row ${active ? 'is-active' : ''} ${selected ? 'is-file-selected' : ''}`}
      data-selectable-file={selectable ? item.id : undefined} style={{ '--tree-depth': depth }}
      draggable={selectable} onDragStart={event => onDragStart(event, kind, item.id)} onDragEnd={onDragEnd}>
      <button type="button" className="notes-file-open" title={title}
        aria-current={active ? 'page' : undefined} aria-pressed={selected ? true : undefined} onClick={event => onOpen(item.id, event)}>
        <span className={`notes-tree-icon ${item.phrase ? 'notes-phrase-icon' : ''}`}>
          {item.phrase ? phraseIcon : <MaterialIcon kind={kind === 'canvas' ? 'canvases' : 'notes'} />}
        </span>
        <span className="notes-file-title">{title}</span>
      </button>
      <button type="button" className="notes-open-beside" aria-label={t('pages.notes.openBesideNamed', { title })} title={t('pages.notes.openBeside')} onClick={() => onOpenBeside(item.id)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4" width="14" height="12" rx="1.5" /><path d="M10 4v12" /></svg>
      </button>
      {onActions && <button type="button" className="notes-tree-more" aria-label={t('pages.notes.itemActions', { name: title })} onClick={onActions}><MoreIcon /></button>}
    </div>
  )
}
