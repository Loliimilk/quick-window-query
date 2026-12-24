import assert from 'node:assert/strict'
import test from 'node:test'
import { exportNotes, planNotesImport, readNotesDrop } from '../../src/features/notes/notesArchive.js'
import { createManualNote } from '../../src/features/notes/noteStore.js'

const read = file => readNotesDrop({ files: [file] })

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
