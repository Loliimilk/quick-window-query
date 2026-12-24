import assert from 'node:assert/strict'
import test from 'node:test'
import { exportNotes, planNotesImport, readNotesDrop } from '../../src/features/notes/notesArchive.js'
import { createManualNote, createPhraseNote, normalizeNote, savePhrase } from '../../src/features/notes/noteStore.js'
import { mergeNoteEdits } from '../../src/features/notes/noteSync.js'

const read = file => readNotesDrop({ files: [file] })

const sentence = {
  id: 'one', source: 'llm', sourceLanguage: 'EN', targetLanguage: 'ru',
  parts: [{ text: 'A cat' }], translation: 'Кот', constructions: []
}

test('translations with the same source ID stay separate across language pairs and reloads', () => {
  const first = savePhrase([], sentence)
  const second = savePhrase(first.notes, { ...sentence, targetLanguage: 'ja', translation: '猫' })
  const third = savePhrase(second.notes, { ...sentence, sourceLanguage: 'fr' })
  const restored = JSON.parse(JSON.stringify(third.notes)).map(normalizeNote)
  const result = savePhrase(restored, { ...sentence, targetLanguage: 'RU', translation: 'Кошка' })
  assert.equal(result.id, first.id)
  assert.equal(new Set(result.notes.map(note => note.id)).size, 3)
  assert.deepEqual(result.notes.map(n => [n.sourceLanguage, n.targetLanguage, n.translation, n.folderId]), [
    ['fr', 'ru', 'Кот', null], ['en', 'ja', '猫', null], ['en', 'ru', 'Кошка', 'phrases:en']
  ])
})

test('legacy phrases keep their links, folder and draft only on an exact match', () => {
  const old = createPhraseNote({ ...sentence, id: 'old', targetLanguage: undefined })
  const note = { ...old, text: 'My draft', title: 'Kitten', folderId: 'subfolder' }
  const incoming = { ...sentence, legacyId: 'old' }
  const other = savePhrase([note], { ...incoming, targetLanguage: 'ja', translation: '猫' })
  assert.equal(other.notes.length, 2)
  assert.deepEqual(other.notes[1], note)
  const updated = savePhrase(other.notes, incoming)
  assert.equal(updated.id, note.id)
  assert.equal(updated.notes.length, 2)
  assert.deepEqual(updated.notes[1], { ...note, targetLanguage: 'ru', sourceId: 'one', updatedAt: updated.notes[1].updatedAt })
  assert.equal(savePhrase(updated.notes, incoming).id, note.id)
})

test('an archive keeps the pair even when the language has no built-in workspace', async () => {
  const explorer = { folders: [], canvases: [] }
  const note = createPhraseNote({ ...sentence, sourceLanguage: 'pt-BR', targetLanguage: 'en' })
  const zip = exportNotes([note], explorer, {})
  const backup = await read(new File([zip], 'backup.zip'))
  const { notes } = planNotesImport(backup, [], explorer, {}).next
  assert.equal(notes[0].sourceLanguage, 'pt-br')
  assert.equal(notes[0].targetLanguage, 'en')
  assert.equal(notes[0].folderId, null)
  assert.equal(planNotesImport(backup, notes, explorer, {}).duplicates.length, 1)
})

test('missing legacy fields are supported but corrupt fields cannot become empty text', () => {
  assert.equal(normalizeNote({ id: 'legacy' }).text, '')
  for (const fields of [
    { text: null }, { text: { draft: 'Keep' } }, { title: [] }, { parts: [null] },
    { parts: [{ text: 123 }] }, { explanations: [{ refs: 'broken' }] },
    { sourceLanguage: 'en!' }, { targetLanguage: ['ru'] },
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
