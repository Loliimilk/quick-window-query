import { useState } from 'react'
import { NOTE_DRAG_TYPE } from '../../../../features/notes/noteConstants.js'

export function useExplorerDrag({ moveNote, moveCanvas, reorder }, expandFolder) {
  const [dragged, setDragged] = useState(null)
  const [dragOver, setDragOver] = useState(null)
  const draggedNoteId = dragged?.kind === 'note' ? dragged.id : null

  function startDrag(event, kind, id) {
    setDragged({ kind, id })
    event.dataTransfer.setData(kind === 'note' ? NOTE_DRAG_TYPE : 'text/plain', id)
    event.dataTransfer.effectAllowed = kind === 'note' ? 'copyMove' : 'move'
  }

  function endDrag() {
    setDragged(null)
    setDragOver(null)
  }

  const dragOverFolder = (event, id) => {
    if (!dragged) return
    event.preventDefault()
    setDragOver(id)
  }
  const dropInFolder = (event, id) => {
    if (!dragged) return
    event.preventDefault()
    if (draggedNoteId) moveNote(draggedNoteId, id)
    else moveCanvas(dragged.id, id)
    endDrag()
    if (id) expandFolder(id)
  }
  const dragOverNote = (event, id) => {
    if (!draggedNoteId || draggedNoteId === id) return
    event.preventDefault()
    setDragOver(id)
  }
  const dropBeforeNote = (event, noteId, folderId) => {
    if (!draggedNoteId || draggedNoteId === noteId) return
    event.preventDefault()
    if (moveNote(draggedNoteId, folderId) !== false) reorder?.(draggedNoteId, noteId)
    endDrag()
  }

  return { startDrag, endDrag, dragOver, setDragOver, dragOverFolder, dropInFolder, dragOverNote, dropBeforeNote }
}
