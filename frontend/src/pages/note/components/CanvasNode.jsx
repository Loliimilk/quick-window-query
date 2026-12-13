import { isEmptyMarkdownTemplate } from '../../../features/notes/markdownTemplates.js'
import { NODE_HEIGHT, NODE_WIDTH, noteLabel } from './canvasLayout.js'

function renderEmphasisPreview(text) {
  const result = []
  const marks = /(?<!\\)(\*\*|__|~~|\*|_)(.+?)\1/g
  let end = 0
  for (const match of text.matchAll(marks)) {
    if (match.index > end) result.push(text.slice(end, match.index))
    const content = renderEmphasisPreview(match[2])
    const key = match.index
    result.push(match[1] === '~~' ? <del key={key}>{content}</del>
      : match[1] === '**' || match[1] === '__' ? <strong key={key}>{content}</strong>
        : <em key={key}>{content}</em>)
    end = match.index + match[0].length
  }
  if (end < text.length) result.push(text.slice(end))
  return result
}

function renderInlinePreview(text) {
  const result = []
  const linksAndCode = /(?<!\\)(\[\[([^\]\n]+)\]\]|\[([^\]\n]+)\]\(([^)\n]+)\)|\[([^\]\n]+)\]|`([^`\n]+)`)/g
  let end = 0
  for (const match of text.matchAll(linksAndCode)) {
    if (match.index > end) result.push(...renderEmphasisPreview(text.slice(end, match.index)))
    if (match[6]) result.push(<code key={match.index}>{match[6]}</code>)
    else {
      const label = match[2] ? match[2].split('|').at(-1) : match[3] || match[5]
      result.push(<span className="notes-canvas-preview-link" key={match.index}>{renderEmphasisPreview(label)}</span>)
    }
    end = match.index + match[0].length
  }
  if (end < text.length) result.push(...renderEmphasisPreview(text.slice(end)))
  return result
}

function parsePreviewLines(markdown) {
  let fence = null
  const lines = []
  for (const line of markdown.split('\n')) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1]
    if (fence) {
      if (marker && marker[0] === fence[0] && marker.length >= fence.length && line.trim() === marker) {
        fence = null
        continue
      }
      lines.push({ text: line, code: true })
      continue
    }
    if (marker) {
      fence = marker
      continue
    }
    lines.push({ text: line, code: false })
  }
  return lines
}

function NotePreview({ markdown }) {
  return <div className="notes-canvas-summary">{parsePreviewLines(markdown).map(({ text, code }, index) => {
    const heading = !code && text.match(/^ {0,3}(#{1,6})[ \t]+(.+)$/)
    const rule = !code && /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(text)
    const bullet = !code && text.match(/^\s*[-*+]\s+(.+)$/)
    return <span key={index}>
      {index > 0 && <br />}
      {code ? <code className="notes-canvas-preview-code">{text}</code>
        : heading ? <span className="notes-canvas-preview-heading">{renderInlinePreview(heading[2])}</span>
          : rule ? <span className="notes-canvas-preview-rule" role="separator" />
            : bullet ? <span>• {renderInlinePreview(bullet[1])}</span>
          : renderInlinePreview(text)}
    </span>
  })}</div>
}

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
            {!phrase && <h3>{renderInlinePreview(title.replace(/^#{1,6}\s+/, ''))}</h3>}
            {phrase && note?.translation && <p className="notes-canvas-translation">{note.translation}</p>}
            {!phrase && summary && <NotePreview markdown={summary} />}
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
