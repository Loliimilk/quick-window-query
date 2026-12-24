import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { saveNotesSnapshot } from './notesArchive.js'

export function useCanvas(initial, draft, onLayoutDraft) {
  const [canvases, setCanvases] = useState(draft?.canvases ?? initial.canvases)
  const [explorer, setExplorer] = useState(draft?.explorer ?? initial.explorer)
  const saved = useRef(initial)
  const pending = useRef(null)

  const flush = useCallback(() => {
    const next = pending.current
    if (!next) return
    try {
      saveNotesSnapshot(next, saved.current)
    } catch {
      onLayoutDraft(next)
      return
    }
    saved.current = next
    pending.current = null
    onLayoutDraft(null)
  }, [onLayoutDraft])

  useLayoutEffect(() => {
    if (saved.current.canvases === canvases && saved.current.explorer === explorer) return
    pending.current = { canvases, explorer }
    const timer = window.setTimeout(flush, 180)
    return () => window.clearTimeout(timer)
  }, [canvases, explorer, flush])

  useLayoutEffect(() => {
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [flush])

  function acceptSnapshot(next) {
    saved.current = { canvases: next.canvases, explorer: next.explorer }
    pending.current = null
    onLayoutDraft(null)
    setCanvases(next.canvases)
    setExplorer(next.explorer)
  }

  return { canvases, setCanvases, explorer, setExplorer, acceptSnapshot, flush }
}
