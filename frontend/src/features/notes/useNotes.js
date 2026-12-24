import { useCallback, useEffect, useRef, useState } from 'react'
import {
  createManualNote,
  createPhraseNote,
  NOTES_STORAGE_KEY,
  readNotes,
  writeNotes
} from './noteStore.js'
import { mergeNoteEdits, withNotesLock } from './noteSync.js'
import { readExplorer } from './explorerStore.js'
import { languageExamples, languageForFolder, noteLanguages, practiceExamples, updateExampleExplanations } from './noteLanguages.js'

const createExamples = examples => examples.map(sentence => updateExampleExplanations(createPhraseNote(sentence)))

const starterCopy = {
  ru: { title: 'Мои заметки', text: 'Здесь могут быть ваши заметки.' },
  en: { title: 'My notes', text: 'You can write your own notes here.' }
}

const originalStarterCopy = {
  en: starterCopy.en,
  ja: { title: '自分のメモ', text: 'ここに自分のメモを書けます。' }
}

function createPersonalStarters() {
  return Object.entries(noteLanguages).map(([id, language]) => {
    const copy = starterCopy[language.targetLanguage] ?? starterCopy.en
    return { ...createManualNote(copy.text, copy.title, language.personal), id: 'starter-personal-' + id }
  })
}

function updatePersonalStarter(note) {
  const languageId = Object.keys(noteLanguages).find(id => note.id === 'starter-personal-' + id)
  if (!languageId || note.updatedAt !== note.createdAt) return note
  const original = originalStarterCopy[languageId]
  const copy = starterCopy[noteLanguages[languageId].targetLanguage]
  if (!original || !copy || note.title !== original.title || note.text !== original.text) return note
  if (note.title === copy.title && note.text === copy.text) return note
  return { ...note, ...copy }
}

const starterBatches = [
  ['qwq.notes.language-examples.v1', () => createExamples(languageExamples)],
  ['qwq.notes.practice-examples.v1', () => createExamples(practiceExamples)],
  ['qwq.notes.personal-starters.v1', createPersonalStarters]
]

function initializeStarters(latest) {
  let current = latest.notes
  const markers = []
  for (const [key, createNotes] of starterBatches) {
    if (window.localStorage.getItem(key)) continue
    const missing = createNotes().filter(starter => !current.some(note => note.id === starter.id))
    if (missing.length) current = [...current, ...missing]
    markers.push(key)
  }
  const updated = current.map(note => updatePersonalStarter(updateExampleExplanations(note)))
  const changed = updated.some((note, index) => note !== latest.notes[index])
  const result = changed ? writeNotes(updated) : latest
  for (const key of markers) window.localStorage.setItem(key, '1')
  return result
}

export function useNotes() {
  const [initialRead] = useState(() => {
    const result = readNotes()
    if (result.error) return result
    let folders
    try {
      folders = readExplorer().folders
    } catch {
      // Defer folder migration until the notebook can be read safely.
      return result
    }
    return {
      ...result,
      notes: result.notes.map(note => note.sourceLanguage && languageForFolder(note.folderId, folders) !== note.sourceLanguage
        ? { ...note, folderId: noteLanguages[note.sourceLanguage].phrases }
        : note)
    }
  })
  const [notes, setNotes] = useState(initialRead.notes)
  const saved = useRef(initialRead)
  const draft = useRef(notes)
  const [readError, setReadError] = useState(initialRead.error)
  const [saveError, setSaveError] = useState(false)

  const accept = useCallback(result => {
    saved.current = result
    draft.current = result.notes
    setNotes(result.notes)
    setReadError(result.error)
    setSaveError(false)
  }, [])

  const saveDraft = useCallback(() => {
    if (readError) return
    return withNotesLock(() => {
      const base = saved.current
      if (draft.current === base.notes) return
      const latest = readNotes(base)
      if (latest.error) throw new Error('Cannot read notes before saving')
      const next = latest === base ? draft.current : mergeNoteEdits(base.notes, draft.current, latest.notes)
      accept(writeNotes(next))
    }).catch(() => setSaveError(true))
  }, [accept, readError])

  const commitNotes = useCallback(getNextNotes => {
    if (readError) return
    draft.current = getNextNotes(draft.current)
    setNotes(draft.current)
    void saveDraft()
  }, [readError, saveDraft])

  useEffect(() => {
    function refresh() {
      if (draft.current !== saved.current.notes) return
      const result = readNotes(saved.current)
      if (result !== saved.current) accept(result)
    }
    function handleStorage(event) {
      if (event.key === NOTES_STORAGE_KEY || event.key === null) refresh()
    }
    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  }, [accept])

  const initialize = useCallback(() => {
    if (readError) return
    void withNotesLock(() => {
      if (draft.current !== saved.current.notes) return
      const latest = readNotes(saved.current)
      accept(latest.error ? latest : initializeStarters(latest))
    }).catch(() => setSaveError(true))
  }, [accept, readError])

  useEffect(initialize, [initialize])

  function retrySave() {
    if (draft.current === saved.current.notes) initialize()
    else void saveDraft()
  }

  // An import preview or deletion plan is only valid for the notes it was built from.
  function commitSnapshot(next, saveSnapshot) {
    return withNotesLock(() => {
      if (readError || draft.current !== notes || readNotes(saved.current) !== saved.current) return false
      const raw = saveSnapshot(next)
      accept({ notes: next.notes, raw, error: false })
      return true
    }).catch(() => false)
  }

  const handleAddPhraseToNotes = useCallback(sentence => {
    const phraseNote = createPhraseNote(sentence)
    const existingNote = notes.find(note =>
      note.source === phraseNote.source && note.sourceId === phraseNote.sourceId
      && note.sourceLanguage === phraseNote.sourceLanguage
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
    retryRead: () => accept(readNotes()),
    commitSnapshot,
    handleAddPhraseToNotes,
    handleCreateNote,
    handleUpdateNote,
    handleReorderNote
  }
}
