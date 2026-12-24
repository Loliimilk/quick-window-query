export const NOTES_STORAGE_KEY = 'qwq.notes.v1'

function getNow() {
  return new Date().toISOString()
}

function createId(prefix) {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}-${crypto.randomUUID()}`
  }

  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function getSentenceText(sentence) {
  return sentence.parts
    .map(part => part.text)
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
}

const isId = value => (typeof value === 'string' && value.trim() !== '') || Number.isSafeInteger(value)
const optionalText = value => value === undefined || typeof value === 'string'

function validExplanation(item) {
  return item && typeof item === 'object' && !Array.isArray(item)
    && (item.id == null || isId(item.id))
    && optionalText(item.category) && optionalText(item.description)
    && (item.refs === undefined || (Array.isArray(item.refs) && item.refs.every(Number.isSafeInteger)))
}

function phraseLanguage(phrase) {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(phrase)) return 'ja'
  if (/[a-z]/i.test(phrase) && !/\p{L}/u.test(phrase.replace(/\p{ASCII}/gu, ''))) return 'en'
  return null
}

export function normalizeNote(note) {
  // Older notes may omit fields. A present but malformed value must not be erased on save.
  if (!isId(note?.id) || ![note.text, note.title, note.phrase, note.translation,
    note.source, note.createdAt, note.updatedAt].every(optionalText)) return null
  if (note.sourceId != null && !isId(note.sourceId)) return null
  if (note.folderId != null && typeof note.folderId !== 'string') return null
  if (note.sourceLanguage != null && !Object.hasOwn(noteLanguages, note.sourceLanguage)) return null
  if (note.parts !== undefined && (!Array.isArray(note.parts)
    || !note.parts.every(part => typeof part?.text === 'string'))) return null
  if (note.explanations !== undefined && (!Array.isArray(note.explanations)
    || !note.explanations.every(validExplanation))) return null

  const createdAt = typeof note.createdAt === 'string' ? note.createdAt : getNow()
  const updatedAt = typeof note.updatedAt === 'string' ? note.updatedAt : createdAt

  return {
    id: String(note.id),
    source: note.source ?? 'manual',
    sourceId: note.sourceId == null ? null : String(note.sourceId),
    sourceLanguage: Object.hasOwn(noteLanguages, note.sourceLanguage) ? note.sourceLanguage
      : note.sourceLanguage === undefined && ['default', 'llm'].includes(note.source) ? phraseLanguage(note.phrase ?? '') : null,
    folderId: note.folderId ?? null,
    title: note.title ?? '',
    phrase: note.phrase ?? '',
    parts: note.parts ?? [],
    translation: note.translation ?? '',
    explanations: (note.explanations ?? []).map(item => ({
      id: item.id == null ? createId('explanation') : String(item.id),
      category: item.category ?? '',
      description: item.description ?? '',
      refs: item.refs ?? []
    })),
    text: note.text ?? '',
    createdAt,
    updatedAt
  }
}

export function readNotes(previous) {
  try {
    const rawNotes = window.localStorage.getItem(NOTES_STORAGE_KEY)
    if (previous?.raw === rawNotes) return previous
    const parsedNotes = rawNotes === null ? [] : JSON.parse(rawNotes)

    if (!Array.isArray(parsedNotes)) return { notes: [], error: true }
    const notes = parsedNotes.map(normalizeNote)
    if (notes.some(note => note === null)) return { notes: [], error: true }
    if (new Set(notes.map(note => note.id)).size !== notes.length) return { notes: [], error: true }
    return { notes, raw: rawNotes, error: false }
  } catch {
    return { notes: [], error: true }
  }
}

export function writeNotes(notes) {
  const raw = JSON.stringify(notes)
  window.localStorage.setItem(NOTES_STORAGE_KEY, raw)
  return { notes, raw, error: false }
}

export function createPhraseNote(sentence, folderId = null) {
  const now = getNow()
  const source = ['llm', 'example'].includes(sentence.source) ? sentence.source : 'default'
  const phrase = getSentenceText(sentence)
  const sourceLanguage = Object.hasOwn(noteLanguages, sentence.sourceLanguage) ? sentence.sourceLanguage
    : phraseLanguage(phrase)

  return {
    id: `note-${source}-${sourceLanguage ?? 'unknown'}-${sentence.id}`,
    source,
    sourceId: String(sentence.id),
    sourceLanguage,
    folderId: noteLanguages[sourceLanguage]?.phrases ?? folderId,
    title: '',
    phrase,
    parts: sentence.parts.map(part => ({ text: part.text })),
    translation: sentence.translation,
    explanations: sentence.constructions.map(construction => ({
      id: String(construction.id),
      category: construction.category,
      description: construction.description,
      refs: construction.refs
    })),
    text: '',
    createdAt: now,
    updatedAt: now
  }
}

export function createManualNote(text = '', title = '', folderId = null) {
  const now = getNow()

  return {
    id: createId('note'),
    source: 'manual',
    sourceId: null,
    sourceLanguage: null,
    folderId,
    title,
    phrase: '',
    parts: [],
    translation: '',
    explanations: [],
    text,
    createdAt: now,
    updatedAt: now
  }
}
import { noteLanguages } from './noteLanguages.js'
