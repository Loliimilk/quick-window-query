import { useEffect, useRef, useState } from 'react'
import { isLanguageCanvas, isLanguageFolder } from '../../../../features/notes/noteLanguages.js'

export function useExplorerMenu(selectedGroup) {
  const [menu, setMenu] = useState(null)
  const contextRow = useRef(null)

  const openActions = (event, kind, id) => {
    event.preventDefault()
    event.stopPropagation()
    if (isLanguageFolder(id) || isLanguageCanvas(id)) return
    const anchor = event.currentTarget.closest('.notes-tree-row, .notes-root-toolbar')
      ?? event.currentTarget.querySelector('.notes-tree-row')
    if (!anchor) return
    const isContextClick = event.type === 'contextmenu'
    if (isContextClick) contextRow.current = anchor
    const fileGroup = kind === 'note' || kind === 'canvas' ? selectedGroup(id) : []
    setMenu(current => current?.kind === kind && current.id === id
      ? null
      : { kind, id, anchor, fileGroup })
  }

  const preventContextActivation = event => {
    const row = contextRow.current
    if (event.button !== 0 || (row?.contains(event.target) && event.detail !== 0)) {
      event.preventDefault()
      event.stopPropagation()
      contextRow.current = null
    }
  }

  useEffect(() => {
    if (!menu) return undefined
    const close = event => {
      // Let the contextmenu handler toggle the item without first clearing its state.
      if (event.button === 2 && event.target.closest?.('.notes-tree-row')) return
      if (!event.target.closest?.('.notes-tree-menu, .notes-tree-more, .notes-archive-menu-toggle')) setMenu(null)
    }
    const escape = event => { if (event.key === 'Escape') setMenu(null) }
    const resize = () => setMenu(null)
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', escape)
    window.addEventListener('resize', resize)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', escape)
      window.removeEventListener('resize', resize)
    }
  }, [menu])

  const resetContextRow = () => { contextRow.current = null }
  const closeMenu = () => setMenu(null)
  return { menu, openActions, closeMenu, resetContextRow, preventContextActivation }
}
