import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export default function useMarkdownMenu(editorViewRef, restoreSelection) {
  const [markdownMenu, setMarkdownMenu] = useState(null)
  const markdownMenuRef = useRef(null)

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
    const position = event.target.closest?.('.cm-editor')
      ? view.posAtCoords({ x: event.clientX, y: event.clientY })
      : null
    const selection = view.state.selection.main
    const insideSelection = position != null && !selection.empty
      && position >= selection.from && position <= selection.to
    if (!insideSelection) {
      view.dispatch({ selection: { anchor: position ?? view.state.doc.length }, scrollIntoView: position != null })
    }
    view.focus()
    const { from, to } = view.state.selection.main
    setMarkdownMenu({ x: event.clientX, y: event.clientY, start: from, end: to })
  }

  return { markdownMenu, markdownMenuRef, openMarkdownMenu, closeMarkdownMenu: () => setMarkdownMenu(null) }
}
