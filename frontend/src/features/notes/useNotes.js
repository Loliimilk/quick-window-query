import { useCallback, useRef, useState } from 'react'
import {
  createManualNote,
  createPhraseNote,
  readNotes,
  writeNotes
} from './noteStore.js'
import { readExplorer } from './explorerStore.js'

export function useNotes() {
  const [initialRead] = useState(() => readNotes())
  const [notes, setNotes] = useState(initialRead.notes)
  const notesRef = useRef(notes)
  const [readError, setReadError] = useState(initialRead.error)
  const [saveError, setSaveError] = useState(false)

  const commitNotes = useCallback((getNextNotes, keepOnFailure = true) => {
    if (readError) return false
    const nextNotes = getNextNotes(notesRef.current)
    const saved = writeNotes(nextNotes)
    if (!saved && !keepOnFailure) {
      setSaveError(true)
      return false
    }
    notesRef.current = nextNotes
    setNotes(nextNotes)
    setSaveError(!saved)
    return saved
  }, [readError])

  const retrySave = useCallback(() => {
    if (readError) return
    setSaveError(!writeNotes(notesRef.current))
  }, [readError])

  const acceptImportedNotes = nextNotes => {
    notesRef.current = nextNotes
    setNotes(nextNotes)
    setSaveError(false)
  }

  const retryRead = useCallback(() => {
    const result = readNotes()
    if (result.error) return
    notesRef.current = result.notes
    setNotes(result.notes)
    setReadError(false)
  }, [])

  const handleAddPhraseToNotes = useCallback(sentence => {
    const phraseNote = createPhraseNote(sentence, readExplorer().activeFolderId)
    const existingNote = notes.find(note =>
      note.source === phraseNote.source && note.sourceId === phraseNote.sourceId
    )

    commitNotes(currentNotes => {
      if (existingNote) {
        return currentNotes.map(note => note.id === existingNote.id
          ? {
            ...note,
            phrase: phraseNote.phrase,
            parts: phraseNote.parts,
            translation: phraseNote.translation,
            explanations: phraseNote.explanations,
            updatedAt: phraseNote.updatedAt
          }
          : note
        )
      }

      return [phraseNote, ...currentNotes]
    })

    return existingNote?.id ?? phraseNote.id
  }, [commitNotes, notes])

  const handleCreateNote = useCallback((text = '', title = '', folderId = null) => {
    const note = createManualNote(text, title, folderId)
    commitNotes(currentNotes => [note, ...currentNotes])
    return note.id
  }, [commitNotes])

  const handleUpdateNote = useCallback((id, patch) => {
    commitNotes(currentNotes => currentNotes.map(note => note.id === id
      ? { ...note, ...patch, updatedAt: new Date().toISOString() }
      : note
    ))
  }, [commitNotes])

  const handleDeleteNote = useCallback(id => {
    return commitNotes(currentNotes => currentNotes.filter(note => note.id !== id), false)
  }, [commitNotes])

  const handleReorderNote = useCallback((draggedId, targetId, placement = 'before') => {
    if (!draggedId || !targetId || draggedId === targetId) return

    commitNotes(currentNotes => {
      const draggedIndex = currentNotes.findIndex(note => note.id === draggedId)
      if (draggedIndex === -1) return currentNotes

      const draggedNote = currentNotes[draggedIndex]
      const notesWithoutDragged = currentNotes.filter(note => note.id !== draggedId)
      const targetIndex = notesWithoutDragged.findIndex(note => note.id === targetId)
      if (targetIndex === -1) return currentNotes

      const insertIndex = placement === 'after' ? targetIndex + 1 : targetIndex
      return [
        ...notesWithoutDragged.slice(0, insertIndex),
        draggedNote,
        ...notesWithoutDragged.slice(insertIndex)
      ]
    })
  }, [commitNotes])

  return {
    notes,
    readError,
    saveError,
    retrySave,
    retryRead,
    acceptImportedNotes,
    handleAddPhraseToNotes,
    handleCreateNote,
    handleUpdateNote,
    handleDeleteNote,
    handleReorderNote
  }
}
