import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { getGrammarCategory } from '../../../grammar/categories.js'
import { findLinkedNote, getWikiTargets } from '../../../features/notes/wikiLinks.js'
import { getEditableMarkdown } from '../../../features/notes/markdownTemplates.js'
import { getNoteTitle } from '../../../features/notes/noteSelectors.js'
import { createMarkdownEditor } from '../editor/markdownLivePreview.js'
import MarkdownActionMenu from './MarkdownActionMenu.jsx'

function NoteSentenceText({ note, hoveredExplanationId, onHoverExplanation }) {
  const partData = {}

  for (const explanation of note.explanations ?? []) {
    const meta = getGrammarCategory(explanation.category)
    for (const ref of explanation.refs ?? []) {
      if (!partData[ref]) {
        partData[ref] = { id: explanation.id, color: meta.color, category: explanation.category }
      }
    }
  }

  if (!note.parts?.length) return note.phrase

  return note.parts.map((part, index) => {
    const highlight = partData[index]
    if (!highlight) return <span key={index}>{part.text}</span>

    return (
      <span
        key={index}
        className={`notes-phrase-part ${hoveredExplanationId === highlight.id ? 'is-highlighted' : ''}`}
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


export default function NoteEditor({ note, notes, onUpdateNote, onOpenNote, t }) {
  const [hoveredExplanationId, setHoveredExplanationId] = useState(null)
  const [markdownMenu, setMarkdownMenu] = useState(null)
  const markdownMenuRef = useRef(null)
  const editorHostRef = useRef(null)
  const editorViewRef = useRef(null)
  const pendingSelectionRef = useRef(null)
  const suppressEditorChangeRef = useRef(false)
  const markdown = getEditableMarkdown(note.text)
  const backlinks = useMemo(() => notes.filter(otherNote =>
    otherNote.id !== note.id
      && getWikiTargets(otherNote.text).some(target => findLinkedNote(target, notes)?.id === note.id)
  ), [note.id, notes])
  const openWikiLink = useCallback(target => {
    const linkedNote = findLinkedNote(target, notes)
    if (linkedNote) onOpenNote(linkedNote.id)
  }, [notes, onOpenNote])
  const title = note.phrase && !note.title?.trim() ? note.phrase : note.title ?? ''
  const editorConfigRef = useRef({
    markdown,
    noteId: note.id,
    onUpdateNote,
    onOpenWikiLink: openWikiLink,
    placeholderText: t('pages.notes.notePlaceholder'),
    ariaLabel: t('pages.notes.noteText')
  })

  useLayoutEffect(() => {
    editorConfigRef.current = {
      markdown,
      noteId: note.id,
      onUpdateNote,
      onOpenWikiLink: openWikiLink,
      placeholderText: t('pages.notes.notePlaceholder'),
      ariaLabel: t('pages.notes.noteText')
    }
  }, [markdown, note.id, onUpdateNote, openWikiLink, t])

  useLayoutEffect(() => {
    const host = editorHostRef.current
    if (!host) return undefined
    const config = editorConfigRef.current
    const view = createMarkdownEditor({
      doc: config.markdown,
      placeholderText: config.placeholderText,
      ariaLabel: config.ariaLabel,
      onOpenWikiLink: target => editorConfigRef.current.onOpenWikiLink(target),
      onChange: text => {
        if (suppressEditorChangeRef.current) return
        const current = editorConfigRef.current
        current.onUpdateNote(current.noteId, { text })
      }
    })
    host.append(view.dom)
    editorViewRef.current = view
    return () => {
      editorViewRef.current = null
      view.destroy()
    }
  }, [])

  useLayoutEffect(() => {
    const view = editorViewRef.current
    if (!view) return
    const currentText = view.state.doc.toString()
    if (currentText !== markdown) {
      suppressEditorChangeRef.current = true
      view.dispatch({ changes: { from: 0, to: currentText.length, insert: markdown } })
      suppressEditorChangeRef.current = false
    }
    const pending = pendingSelectionRef.current
    if (pending) {
      const limit = view.state.doc.length
      view.dispatch({
        selection: {
          anchor: Math.min(pending.start, limit),
          head: Math.min(pending.end, limit)
        },
        scrollIntoView: true
      })
      view.focus()
      pendingSelectionRef.current = null
    }
  }, [markdown])

  const restoreSelection = useCallback((start, end) => {
    pendingSelectionRef.current = { start, end }
    requestAnimationFrame(() => {
      const view = editorViewRef.current
      if (!view) return
      const limit = view.state.doc.length
      view.dispatch({
        selection: { anchor: Math.min(start, limit), head: Math.min(end, limit) },
        scrollIntoView: true
      })
      view.focus()
      pendingSelectionRef.current = null
    })
  }, [])

  useEffect(() => {
    if (markdown !== (note.text ?? '')) onUpdateNote(note.id, { text: markdown })
  }, [markdown, note.id, note.text, onUpdateNote])

  useLayoutEffect(() => {
    if (!markdownMenu || !markdownMenuRef.current) return
    const bounds = markdownMenuRef.current.getBoundingClientRect()
    const x = Math.max(8, Math.min(markdownMenu.x, window.innerWidth - bounds.width - 8))
    const y = Math.max(8, Math.min(markdownMenu.y, window.innerHeight - bounds.height - 8))
    if (x !== markdownMenu.x || y !== markdownMenu.y) setMarkdownMenu(value => ({ ...value, x, y }))
    markdownMenuRef.current.querySelector('[role="menuitem"]')?.focus({ preventScroll: true })
  }, [markdownMenu])

  useEffect(() => {
    if (!markdownMenu) return undefined
    const dismissOutside = event => {
      if (!markdownMenuRef.current?.contains(event.target)) setMarkdownMenu(null)
    }
    const dismissOnKey = event => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setMarkdownMenu(null)
        restoreSelection(markdownMenu.start, markdownMenu.end)
      }
    }
    const dismissOnViewportChange = () => setMarkdownMenu(null)
    document.addEventListener('pointerdown', dismissOutside)
    document.addEventListener('keydown', dismissOnKey)
    document.addEventListener('scroll', dismissOnViewportChange, true)
    window.addEventListener('resize', dismissOnViewportChange)
    return () => {
      document.removeEventListener('pointerdown', dismissOutside)
      document.removeEventListener('keydown', dismissOnKey)
      document.removeEventListener('scroll', dismissOnViewportChange, true)
      window.removeEventListener('resize', dismissOnViewportChange)
    }
  }, [markdownMenu, restoreSelection])

  const openMarkdownMenu = event => {
    const inDocument = event.target.closest?.('.notes-editor-document')
    const view = editorViewRef.current
    const excluded = event.target.closest?.('.notes-document-header, .notes-source-material, .notes-backlinks, input, button, a, summary, select')
    if (!inDocument || excluded || !view) return
    event.preventDefault()
    event.stopPropagation()
    if (!event.target.closest?.('.cm-editor')) {
      const end = view.state.doc.length
      view.dispatch({ selection: { anchor: end } })
      view.focus()
    }
    const { from: start, to: end } = view.state.selection.main
    setMarkdownMenu({ x: event.clientX, y: event.clientY, start, end })
  }

  return (
    <article className="notes-editor-scroll">
      <div
        className="notes-editor-document"
        onContextMenu={openMarkdownMenu}
        onClick={event => {
          if (event.target.closest?.('input, button, a, summary, select, .cm-editor')) return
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
                  hoveredExplanationId={hoveredExplanationId}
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
            {(note.explanations?.length ?? 0) > 0 && (
              <details className="notes-grammar-details">
                <summary>{t('pages.notes.grammarCount', { count: note.explanations.length })}</summary>
                <div className="notes-grammar-list">
                  {note.explanations.map(explanation => {
                    const meta = getGrammarCategory(explanation.category)
                    return (
                      <div
                        key={explanation.id}
                        className={'notes-grammar-item ' + (hoveredExplanationId === explanation.id ? 'is-highlighted' : '')}
                        style={{ '--grammar-color': meta.color }}
                        onMouseEnter={() => setHoveredExplanationId(explanation.id)}
                        onMouseLeave={() => setHoveredExplanationId(null)}
                      >
                        <span>{t(meta.label)}</span>
                        <p>{explanation.description}</p>
                      </div>
                    )
                  })}
                </div>
              </details>
            )}
          </section>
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
                  <button type="button" onClick={() => onOpenNote(backlink.id)}>{getNoteTitle(backlink, t)}</button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      {markdownMenu && (
        <MarkdownActionMenu
          text={markdown}
          selection={{ start: markdownMenu.start, end: markdownMenu.end }}
          position={markdownMenu}
          menuRef={markdownMenuRef}
          onRestoreSelection={restoreSelection}
          onEdit={(nextText, start, end) => {
            pendingSelectionRef.current = { start, end }
            onUpdateNote(note.id, { text: nextText })
          }}
          onClose={() => setMarkdownMenu(null)}
          t={t}
        />
      )}
    </article>
  )
}
