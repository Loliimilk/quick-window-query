import { useRef, useState } from 'react'
import { isLanguageCanvas } from '../../../../features/notes/noteLanguages.js'

export function useExplorerSelection(activeNoteId, onOpen, onOpenBeside, onSelectFolder) {
  const listRef = useRef(null)
  const rangeAnchor = useRef(null)
  const [selectedFiles, setSelectedFiles] = useState(null)
  const [folderSelection, setFolderSelection] = useState({ id: undefined, documentId: activeNoteId })
  const selectedFolderId = folderSelection.documentId === activeNoteId ? folderSelection.id : undefined

  const visibleFileIds = () => Array.from(listRef.current.querySelectorAll('[data-selectable-file]'), row => row.dataset.selectableFile)
  const selectFile = (id, event) => {
    if (!isLanguageCanvas(id) && (event.ctrlKey || event.shiftKey)) {
      const visible = visibleFileIds()
      if (event.shiftKey) {
        const anchor = visible.includes(rangeAnchor.current) ? rangeAnchor.current : activeNoteId
        const first = visible.indexOf(anchor)
        const last = visible.indexOf(id)
        const range = first < 0 ? [id] : visible.slice(Math.min(first, last), Math.max(first, last) + 1)
        if (first < 0) rangeAnchor.current = id
        setSelectedFiles(current => new Set(event.ctrlKey ? [...(current ?? []), ...range] : range))
      } else {
        const previous = rangeAnchor.current === activeNoteId ? activeNoteId : null
        rangeAnchor.current = id
        setSelectedFiles(current => {
          const next = new Set(current ?? (previous ? [previous] : []))
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }
      return
    }
    rangeAnchor.current = isLanguageCanvas(id) ? null : id
    setSelectedFiles(null)
    openFile(id)
  }
  const openFile = id => {
    setFolderSelection({ id: undefined, documentId: id })
    onOpen(id)
  }
  const openFileBeside = id => {
    setFolderSelection({ id: undefined, documentId: id })
    onOpenBeside(id)
  }
  const markFolder = id => {
    rangeAnchor.current = null
    setSelectedFiles(null)
    setFolderSelection({ id, documentId: activeNoteId })
  }
  const selectFolder = id => {
    markFolder(id)
    onSelectFolder(id)
  }

  const selectedGroup = id => selectedFiles?.has(id)
    ? visibleFileIds().filter(fileId => selectedFiles.has(fileId))
    : []

  return {
    listRef, selectedFiles, selectedFolderId, selectedGroup,
    selectFile, markFolder, selectFolder, openFile, openFileBeside
  }
}
