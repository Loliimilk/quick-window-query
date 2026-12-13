import { isEmptyMarkdownTemplate } from '../../../features/notes/markdownTemplates.js'
import { NODE_HEIGHT, NODE_WIDTH, noteLabel } from './canvasLayout.js'

export default function CanvasNode({
  node,
  note,
  selected,
  connecting,
  connectionMode,
  t,
  onSelect,
  onMoveStart,
  onOpenNote,
  onChangeText,
  onRemove
}) {
  const title = node.type === 'note' ? noteLabel(note, t) : t('pages.notes.canvasText')
  const phrase = note?.phrase
  const summary = isEmptyMarkdownTemplate(note?.text) ? '' : note?.text?.trim()

  return (
    <article
      className={`notes-canvas-node ${selected ? 'is-selected' : ''} ${connecting ? 'is-connect-source' : ''} ${connectionMode ? 'is-connection-target' : ''} ${phrase ? 'has-phrase' : ''}`}
      data-canvas-node={node.id}
      style={{ left: node.x, top: node.y, width: NODE_WIDTH, height: NODE_HEIGHT }}
      tabIndex={0}
      aria-label={title}
      onClickCapture={event => {
        if (!connectionMode || event.target.closest('.notes-canvas-node-remove')) return
        event.preventDefault()
        event.stopPropagation()
        onSelect(node.id)
      }}
      onClick={() => onSelect(node.id)}
      onDoubleClick={event => {
        if (connectionMode) {
          event.preventDefault()
          return
        }
        if (node.type === 'note') onOpenNote(node.noteId)
      }}
      onKeyDown={event => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect(node.id)
        }
      }}
    >
      <div
        className="notes-canvas-node-head"
        onPointerDown={event => onMoveStart(event, node)}
      >
        <span className="notes-canvas-node-kind">
          {node.type === 'text' ? t('pages.notes.canvasText') : phrase ? t('pages.notes.phraseLabel') : t('pages.notes.noteLabel')}
        </span>
        <button
          type="button"
          className="notes-canvas-node-remove"
          aria-label={t('pages.notes.removeCanvasNode')}
          title={t('pages.notes.removeCanvasNode')}
          onPointerDown={event => event.stopPropagation()}
          onClick={event => {
            event.stopPropagation()
            onRemove(node.id)
          }}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="m4 4 8 8M12 4l-8 8" />
          </svg>
        </button>
      </div>

      <div className="notes-canvas-node-body">
        {node.type === 'text' ? (
          <textarea
            value={node.text}
            aria-label={t('pages.notes.canvasText')}
            placeholder={t('pages.notes.canvasTextPlaceholder')}
            onPointerDown={event => event.stopPropagation()}
            onClick={event => event.stopPropagation()}
            onChange={event => onChangeText(node.id, event.target.value)}
          />
        ) : (
          <>
            {phrase && <blockquote>{phrase}</blockquote>}
            {!phrase && <h3>{title}</h3>}
            {phrase && note?.translation && <p className="notes-canvas-translation">{note.translation}</p>}
            {!phrase && summary && <p className="notes-canvas-summary">{summary}</p>}
            {note?.explanations?.[0]?.description && (
              <p className="notes-canvas-insight">{note.explanations[0].description}</p>
            )}
            <button
              type="button"
              className="notes-canvas-open"
              onPointerDown={event => event.stopPropagation()}
              onClick={event => {
                event.stopPropagation()
                onOpenNote(node.noteId)
              }}
            >
              {t('pages.notes.openNote')}
            </button>
          </>
        )}
      </div>
    </article>
  )
}
