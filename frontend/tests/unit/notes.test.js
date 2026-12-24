import assert from 'node:assert/strict'
import test from 'node:test'
import { exportNotes, planNotesImport, readNotesDrop } from '../../src/features/notes/notesArchive.js'
import { createManualNote, normalizeNote } from '../../src/features/notes/noteStore.js'
import { mergeNoteEdits } from '../../src/features/notes/noteSync.js'

const read = file => readNotesDrop({ files: [file] })

test('missing legacy fields are supported but corrupt fields cannot become empty text', () => {
  assert.equal(normalizeNote({ id: 'legacy' }).text, '')
  for (const fields of [
    { text: null }, { text: { draft: 'Keep' } }, { title: [] }, { parts: [null] },
    { parts: [{ text: 123 }] }, { explanations: [{ refs: 'broken' }] },
  ]) {
    assert.equal(normalizeNote({ id: 'bad', ...fields }), null)
  }
})

test('retry keeps independent edits, additions and deletions from another tab', () => {
  const a = createManualNote('A')
  const b = createManualNote('B')
  const c = createManualNote('C')
  const d = createManualNote('D')
  const changedA = { ...a, text: 'A2' }
  const changedB = { ...b, text: 'B2' }
  assert.deepEqual(mergeNoteEdits([a, b, c], [changedA, b, c], [d, changedB, a]), [d, changedB, changedA])
  assert.deepEqual(mergeNoteEdits([a, b], [b, a], [d, a, changedB]), [d, changedB, a])
})

test('a stale draft cannot overwrite a concurrent edit or resurrect a deleted note', () => {
  const original = createManualNote('Original')
  const draft = { ...original, text: 'Local' }
  const remote = { ...original, text: 'Remote' }
  assert.throws(() => mergeNoteEdits([original], [draft], [remote]), /Concurrent/)
  assert.throws(() => mergeNoteEdits([original], [draft], []), /Concurrent/)
})

test('ZIP round trip skips duplicates and Markdown collisions preserve both notes', async () => {
  const explorer = { folders: [], canvases: [] }
  const note = createManualNote('original', 'Alpha')
  const plan = data => planNotesImport(data, [note], explorer, {})
  const zip = exportNotes([note], explorer, {})
  const backup = await read(new File([zip], 'backup.zip'))
  assert.equal(plan(backup).duplicates.length, 1)
  const incoming = await read(new File(['new'], 'Alpha.md'))
  const { notes } = plan(incoming).next
  assert.equal(notes.find(n => n.text === 'new').title, 'Alpha (2)')
  assert.equal(notes.find(n => n.id === note.id).text, 'original')
})

test('imports reject invalid paths', async () => {
  for (const name of ['../test.md', 'bad:drive.md', 'abc\\bad.md', 't\x1ft.md']) {
    await assert.rejects(read(new File(['body'], name)), /Invalid notes archive/)
  }
})
