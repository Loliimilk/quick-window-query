import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { startCompletion } from '@codemirror/autocomplete'
import { createMarkdownEditor } from '../editor/createMarkdownEditor.js'
import { toggleInlineMarkup } from '../editor/markdownCommands.js'
import { getEditableMarkdown } from '../../../features/notes/markdownTemplates.js'

export default function useMarkdownEditor({ note, onUpdateNote, openWikiLink, wikiTitles, t }) {
  const editorHostRef = useRef(null)
  const editorViewRef = useRef(null)
  const pendingSelectionRef = useRef(null)
  const suppressEditorChangeRef = useRef(false)
  const markdown = getEditableMarkdown(note.text)
  const editorConfigRef = useRef(null)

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
      try {
        view.dispatch({ changes: { from: 0, to: currentText.length, insert: markdown } })
      } finally {
        suppressEditorChangeRef.current = false
      }
    }
    applyPendingSelection()
  }, [markdown])

  function applyPendingSelection() {
    const view = editorViewRef.current
    const pending = pendingSelectionRef.current
    if (!view || !pending) return
    pendingSelectionRef.current = null
    const limit = view.state.doc.length
    const anchor = Math.max(0, Math.min(pending.start, limit))
    const head = Math.max(anchor, Math.min(pending.end, limit))
    view.dispatch({ selection: { anchor, head }, scrollIntoView: true })
    view.focus()
  }

  const restoreSelection = useCallback((start, end) => {
    if (!Number.isInteger(start) || !Number.isInteger(end)) return
    pendingSelectionRef.current = { start, end }
    requestAnimationFrame(applyPendingSelection)
  }, [])

  useEffect(() => {
    if (markdown !== (note.text ?? '')) onUpdateNote(note.id, { text: markdown })
  }, [markdown, note.id, note.text, onUpdateNote])

  function formatInline(marker, start, end) {
    const view = editorViewRef.current
    if (!view) return false
    view.dispatch({ selection: { anchor: start, head: end } })
    const handled = toggleInlineMarkup(view, marker)
    view.focus()
    return handled
  }

  function editMarkdown(nextText, start, end = start) {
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
  }

  return { markdown, editorHostRef, editorViewRef, restoreSelection, formatInline, editMarkdown }
}
