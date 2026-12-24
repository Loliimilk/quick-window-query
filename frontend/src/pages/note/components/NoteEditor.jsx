import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { setSelectedCompletion, startCompletion } from '@codemirror/autocomplete'
import { getGrammarCategory } from '../../../grammar/categories.js'
import { findLinkedNote, getNoteLinkTitle, getWikiTargets } from '../../../features/notes/wikiLinks.js'
import { getEditableMarkdown } from '../../../features/notes/markdownTemplates.js'
import { getNoteTitle } from '../../../features/notes/noteSelectors.js'
import { createMarkdownEditor, toggleInlineMarkup } from '../editor/markdownLivePreview.js'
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
  const [markdownMenu, setMarkdownMenu] = useState(null)
  const [externalLink, setExternalLink] = useState(null)
  const externalLinkDialogRef = useRef(null)
  const externalLinkTitleId = useId()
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
  const editorConfigRef = useRef({
    markdown,
    noteId: note.id,
    onUpdateNote,
    onOpenWikiLink: openWikiLink,
    wikiTitles,
    placeholderText: t('pages.notes.notePlaceholder'),
    ariaLabel: t('pages.notes.noteText'),
    codeCopyLabels: {
      copy: t('pages.notes.copyCode'),
      copied: t('pages.notes.codeCopied'),
      failed: t('pages.notes.copyCodeFailed')
    }
  })

  useLayoutEffect(() => {
    editorConfigRef.current = {
      markdown,
      noteId: note.id,
      onUpdateNote,
      onOpenWikiLink: openWikiLink,
      wikiTitles,
      placeholderText: t('pages.notes.notePlaceholder'),
      ariaLabel: t('pages.notes.noteText'),
      codeCopyLabels: {
        copy: t('pages.notes.copyCode'),
        copied: t('pages.notes.codeCopied'),
        failed: t('pages.notes.copyCodeFailed')
      }
    }
  }, [markdown, note.id, onUpdateNote, openWikiLink, wikiTitles, t])

  useLayoutEffect(() => {
    const host = editorHostRef.current
    if (!host) return undefined
    const config = editorConfigRef.current
    const view = createMarkdownEditor({
      doc: config.markdown,
      placeholderText: config.placeholderText,
      ariaLabel: config.ariaLabel,
      getCodeCopyLabels: () => editorConfigRef.current.codeCopyLabels,
      onOpenWikiLink: (target, beside) => editorConfigRef.current.onOpenWikiLink(target, beside),
      getWikiTitles: () => editorConfigRef.current.wikiTitles,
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
      const start = Number.isInteger(pending.start) ? Math.max(0, Math.min(pending.start, limit)) : 0
      const end = Number.isInteger(pending.end) ? Math.max(start, Math.min(pending.end, limit)) : start
      view.dispatch({
        selection: {
          anchor: start,
          head: end
        },
        scrollIntoView: true
      })
      view.focus()
      pendingSelectionRef.current = null
    }
  }, [markdown])

  const restoreSelection = useCallback((start, end) => {
    if (!Number.isInteger(start) || !Number.isInteger(end)) return
    const safeStart = Math.max(0, start)
    const safeEnd = Math.max(safeStart, end)
    pendingSelectionRef.current = { start, end }
    requestAnimationFrame(() => {
      const view = editorViewRef.current
      if (!view) return
      const limit = view.state.doc.length
      view.dispatch({
        selection: { anchor: Math.min(safeStart, limit), head: Math.min(safeEnd, limit) },
        scrollIntoView: true
      })
      view.focus()
      pendingSelectionRef.current = null
    })
  }, [])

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

  useEffect(() => {
    if (markdown !== (note.text ?? '')) onUpdateNote(note.id, { text: markdown })
  }, [markdown, note.id, note.text, onUpdateNote])

  useLayoutEffect(() => {
    if (!markdownMenu || !markdownMenuRef.current) return
    const bounds = markdownMenuRef.current.getBoundingClientRect()
    const x = Math.max(8, Math.min(markdownMenu.x, window.innerWidth - bounds.width - 8))
    const y = Math.max(8, Math.min(markdownMenu.y, window.innerHeight - bounds.height - 8))
    if (x !== markdownMenu.x || y !== markdownMenu.y) setMarkdownMenu(value => ({ ...value, x, y }))
    markdownMenuRef.current.focus({ preventScroll: true })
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
    const excluded = event.target.closest?.('.notes-document-header, .notes-source-material, .notes-editor-insights, .notes-backlinks, input, button, a, summary, select')
    if (!inDocument || excluded || !view) return
    event.preventDefault()
    event.stopPropagation()
    if (!event.target.closest?.('.cm-editor')) {
      const end = view.state.doc.length
      view.dispatch({ selection: { anchor: end } })
      view.focus()
    } else {
      const position = view.posAtCoords({ x: event.clientX, y: event.clientY })
      const selection = view.state.selection.main
      const validSelection = Number.isInteger(selection.from)
        && Number.isInteger(selection.to)
        && selection.from >= 0
        && selection.to <= view.state.doc.length
      const safePosition = Number.isInteger(position) && position >= 0 && position <= view.state.doc.length
        ? position
        : view.state.doc.length
      const clickInsideSelection = validSelection
        && !selection.empty
        && Number.isInteger(position)
        && position >= selection.from
        && position <= selection.to
      if (!clickInsideSelection) {
        view.dispatch({ selection: { anchor: safePosition }, scrollIntoView: true })
      }
      view.focus()
    }
    const currentSelection = view.state.selection.main
    const start = Number.isInteger(currentSelection.from) && currentSelection.from >= 0
      ? currentSelection.from
      : 0
    const end = Number.isInteger(currentSelection.to) && currentSelection.to >= start
      ? Math.min(currentSelection.to, view.state.doc.length)
      : start
    setMarkdownMenu({ x: event.clientX, y: event.clientY, start, end })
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
          onInlineFormat={(marker, start, end) => {
            const view = editorViewRef.current
            if (!view) return false
            view.dispatch({ selection: { anchor: start, head: end } })
            const handled = toggleInlineMarkup(view, marker)
            view.focus()
            return handled
          }}
          onEdit={(nextText, start, end = start) => {
            const view = editorViewRef.current
            if (!view) return
            const current = view.state.doc.toString()
            if (current !== markdown) return
            let prefix = 0
            while (prefix < current.length && prefix < nextText.length && current[prefix] === nextText[prefix]) prefix += 1
            let suffix = 0
            while (suffix < current.length - prefix && suffix < nextText.length - prefix
              && current[current.length - suffix - 1] === nextText[nextText.length - suffix - 1]) suffix += 1
            view.dispatch({
              changes: { from: prefix, to: current.length - suffix, insert: nextText.slice(prefix, nextText.length - suffix) },
              selection: { anchor: start, head: end },
              scrollIntoView: true
            })
            view.focus()
            if (nextText.slice(start - 2, start) === '[[') startCompletion(view)
          }}
          onClose={() => setMarkdownMenu(null)}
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
