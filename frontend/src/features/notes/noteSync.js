import { NOTES_STORAGE_KEY } from './noteStore.js'

// Keep the read, merge and write together even when two tabs save in the same frame.
export async function withNotesLock(save) {
  if (navigator.locks) return navigator.locks.request(NOTES_STORAGE_KEY, save)
  return save()
}

function sameNote(a, b) {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}

// Ordinary edits add, change or reorder notes. Deletions use the snapshot transaction.
export function mergeNoteEdits(base, draft, latest) {
  const original = new Map(base.map(note => [note.id, note]))
  const merged = new Map(latest.map(note => [note.id, note]))
  const added = []
  let position = 0
  let reordered = false
  for (const note of draft) {
    const before = original.get(note.id)
    if (before) {
      if (base[position].id !== note.id) reordered = true
      position++
    }
    if (sameNote(before, note)) continue
    const current = merged.get(note.id)
    if (sameNote(current, note)) continue
    if (!sameNote(before, current)) throw new Error('Concurrent edit to the same note')
    if (!before) added.push(note)
    merged.set(note.id, note)
  }
  if (!reordered) return [...added, ...latest.map(note => merged.get(note.id))]
  const ordered = draft.map(note => merged.get(note.id)).filter(Boolean)
  const localIds = new Set(draft.map(note => note.id))
  return [...latest.filter(note => !localIds.has(note.id)), ...ordered]
}
