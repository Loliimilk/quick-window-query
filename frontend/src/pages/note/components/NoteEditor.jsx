import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { setSelectedCompletion } from '@codemirror/autocomplete'
import useMarkdownEditor from '../hooks/useMarkdownEditor.js'
import useMarkdownMenu from '../hooks/useMarkdownMenu.js'
import { getGrammarCategory } from '../../../grammar/categories.js'
import { findLinkedNote, getNoteLinkTitle, getWikiTargets } from '../../../features/notes/wikiLinks.js'
import { getNoteTitle } from '../../../features/notes/noteSelectors.js'
import MarkdownActionMenu from './MarkdownActionMenu.jsx'

function NoteSentenceText({ note, activeExplanationId, onHoverExplanation }) {
  const partData = {}

  for (const explanation of note.explanations ?? []) {
    const meta = getGrammarCategory(explanation.category)
    for (const ref of explanation.refs ?? []) {
      if (!partData[ref]) partData[ref] = []
      partData[ref].push({ id: explanation.id, color: meta.color, category: explanation.category })
    }
  }

  if (!note.parts?.length) return note.phrase

  return note.parts.map((part, index) => {
    const highlights = partData[index]
    const highlight = highlights?.find(item => item.id === activeExplanationId) ?? highlights?.[0]
    if (!highlight) return <span key={index}>{part.text}</span>

    return (
      <span
        key={index}
        className={`notes-phrase-part ${activeExplanationId === highlight.id ? 'is-highlighted' : ''}`}
        data-category={highlight.category}
        onMouseEnter={() => onHoverExplanation(highlight.id)}
        onMouseLeave={() => onHoverExplanation(null)}
        style={{ '--grammar-color': highlight.color }}
      >
        {part.text}
      </span>
    )
  })
}


export default function NoteEditor({ note, notes, canvasDocuments, onUpdateNote, onOpenNote, t }) {
  const [hoveredExplanationId, setHoveredExplanationId] = useState(null)
  const activeExplanationId = hoveredExplanationId
  const [clipboardError, setClipboardError] = useState(false)
  const [externalLink, setExternalLink] = useState(null)
  const externalLinkDialogRef = useRef(null)
  const externalLinkTitleId = useId()
  const backlinks = useMemo(() => notes.filter(otherNote =>
    otherNote.id !== note.id
      && getWikiTargets(otherNote.text).some(target => findLinkedNote(target, notes)?.id === note.id)
  ), [note.id, notes])
  const canvasLinks = useMemo(() => canvasDocuments.map(canvas => ({
    id: canvas.id,
    title: `${canvas.name || t('pages.notes.canvasDocument')}.canvas`
  })), [canvasDocuments, t])
  const openWikiLink = useCallback((target, beside) => {
    const linkedNote = findLinkedNote(target, notes)
    const linkedCanvas = canvasLinks.find(canvas => canvas.title.toLowerCase() === target.toLowerCase())
    const id = linkedNote?.id ?? linkedCanvas?.id
    if (id) onOpenNote(id, beside)
  }, [notes, canvasLinks, onOpenNote])
  const wikiTitles = useMemo(() => [...new Set([
    ...notes.filter(item => item.id !== note.id).map(getNoteLinkTitle).filter(Boolean),
    ...canvasLinks.map(canvas => canvas.title)
  ])], [notes, note.id, canvasLinks])
  const title = note.phrase && !note.title?.trim() ? note.phrase : note.title ?? ''
  const { markdown, editorHostRef, editorViewRef, restoreSelection, formatInline, editMarkdown } =
    useMarkdownEditor({ note, onUpdateNote, openWikiLink, wikiTitles, t })
  const { markdownMenu, markdownMenuRef, openMarkdownMenu, closeMarkdownMenu } =
    useMarkdownMenu(editorViewRef, restoreSelection)

  useLayoutEffect(() => {
    if (externalLink) externalLinkDialogRef.current.showModal()
  }, [externalLink])

  const insertExternalLink = event => {
    event.preventDefault()
    const input = event.currentTarget.elements.namedItem('url')
    let url
    try {
      url = new URL(input.value.trim())
      if (!['http:', 'https:'].includes(url.protocol)) throw new TypeError()
    } catch {
      input.setCustomValidity(t('pages.notes.markdownMenu.urlInvalid'))
      input.reportValidity()
      return
    }

    const view = editorViewRef.current
    const { start, end } = externalLink
    const label = view.state.sliceDoc(start, end).replace(/[\\[\]]/g, character => '\\' + character).replace(/\r?\n/g, ' ') || url.href
    const destination = url.href.replace(/\(/g, '%28').replace(/\)/g, '%29')
    const insert = `[${label}](${destination})`
    view.dispatch({ changes: { from: start, to: end, insert } })
    externalLinkDialogRef.current.close()
    setExternalLink(null)
    restoreSelection(start + insert.length, start + insert.length)
  }

  return (
    <article className="notes-editor-scroll">
      <div
        className={`notes-editor-document ${note.phrase ? 'has-phrase' : ''} ${(note.explanations?.length ?? 0) > 0 ? 'has-insights' : ''}`}
        onContextMenu={openMarkdownMenu}
        onMouseMoveCapture={event => {
          const option = event.target.closest?.('.cm-tooltip-autocomplete [role="option"]')
          if (!option) return
          const index = Number(option.id.match(/-(\d+)$/)?.[1])
          const view = editorViewRef.current
          if (Number.isInteger(index) && view) view.dispatch({ effects: setSelectedCompletion(index) })
        }}
        onClick={event => {
          if (event.target.closest?.('input, button, a, summary, select, .cm-editor, .notes-editor-insights')) return
          if (window.getSelection()?.toString()) return
          const view = editorViewRef.current
          if (!view) return
          const end = view.state.doc.length
          view.dispatch({ selection: { anchor: end } })
          view.focus()
        }}
      >
        <header className="notes-document-header">
          <div className="notes-document-title-area">
            {note.phrase && !note.title?.trim() ? (
              <h1 className="notes-phrase-title">
                <NoteSentenceText
                  note={note}
                  activeExplanationId={activeExplanationId}
                  onHoverExplanation={setHoveredExplanationId}
                />
              </h1>
            ) : (
              <input
                className="notes-title-input"
                value={title}
                onChange={event => onUpdateNote(note.id, { title: event.target.value })}
                placeholder={t('pages.notes.noteTitlePlaceholder')}
                aria-label={t('pages.notes.noteTitle')}
              />
            )}
          </div>
        </header>
        {note.phrase && (
          <section className="notes-source-material" aria-label={t('pages.notes.savedPhrase')}>
            {note.translation && <p className="notes-source-translation">{note.translation}</p>}
          </section>
        )}
        {(note.explanations?.length ?? 0) > 0 && (
          <aside className="notes-editor-insights" aria-label={t('pages.notes.grammarCount', { count: note.explanations.length })}>
            {note.explanations.map(explanation => {
              const meta = getGrammarCategory(explanation.category)
              return (
                <div
                  key={explanation.id}
                  className={`notes-editor-insight ${activeExplanationId === explanation.id ? 'is-highlighted' : ''}`}
                  style={{ '--grammar-color': meta.color }}
                  onMouseEnter={() => setHoveredExplanationId(explanation.id)}
                  onMouseLeave={() => setHoveredExplanationId(null)}
                >
                  <span className="notes-editor-insight-label">{t(meta.label)}</span>
                  <span className="notes-editor-insight-text">{explanation.description}</span>
                </div>
              )
            })}
          </aside>
        )}
        <div className="notes-body-region">
          <div ref={editorHostRef} className="notes-markdown-editor" />
        </div>
        {backlinks.length > 0 && (
          <details className="notes-backlinks">
            <summary>{t('pages.notes.backlinks', { count: backlinks.length })}</summary>
            <ul>
              {backlinks.map(backlink => (
                <li key={backlink.id}>
                  <button type="button" onClick={event => onOpenNote(backlink.id, event.ctrlKey)}>{getNoteTitle(backlink, t)}</button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      {clipboardError && (
        <div className="notes-save-error" role="alert">
          {t('pages.notes.clipboardFailed')}
          <button type="button" onClick={() => setClipboardError(false)}>OK</button>
        </div>
      )}
      {markdownMenu && (
        <MarkdownActionMenu
          text={markdown}
          selection={{ start: markdownMenu.start, end: markdownMenu.end }}
          position={markdownMenu}
          menuRef={markdownMenuRef}
          onClipboardError={() => setClipboardError(true)}
          onRestoreSelection={restoreSelection}
          onExternalLink={setExternalLink}
          onInlineFormat={formatInline}
          onEdit={editMarkdown}
          onClose={closeMarkdownMenu}
          t={t}
        />
      )}
      {externalLink && (
        <dialog
          ref={externalLinkDialogRef}
          className="notes-link-dialog"
          aria-labelledby={externalLinkTitleId}
          onClose={() => {
            setExternalLink(null)
            restoreSelection(externalLink.start, externalLink.end)
          }}
        >
          <form onSubmit={insertExternalLink}>
            <h2 id={externalLinkTitleId}>{t('pages.notes.markdownMenu.externalLink')}</h2>
            <label>
              {t('pages.notes.markdownMenu.urlPrompt')}
              <input name="url" type="url" placeholder="https://example.com" required onInput={event => event.currentTarget.setCustomValidity('')} />
            </label>
            <div className="notes-link-dialog-actions">
              <button type="button" onClick={() => externalLinkDialogRef.current.close()}>{t('pages.notes.markdownMenu.cancel')}</button>
              <button type="submit">{t('pages.notes.markdownMenu.insertLink')}</button>
            </div>
          </form>
        </dialog>
      )}
    </article>
  )
}
