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

function normalizeExplanation(explanation) {
  if (!explanation || typeof explanation !== 'object') {
    return null
  }

  return {
    id: explanation.id == null ? createId('explanation') : String(explanation.id),
    category: typeof explanation.category === 'string' ? explanation.category : '',
    description: typeof explanation.description === 'string' ? explanation.description : '',
    refs: Array.isArray(explanation.refs) ? explanation.refs : []
  }
}

function normalizePart(part) {
  if (!part || typeof part !== 'object') {
    return null
  }

  return {
    text: typeof part.text === 'string' ? part.text : ''
  }
}

function phraseLanguage(phrase) {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(phrase)) return 'ja'
  if (/[a-z]/i.test(phrase) && !/\p{L}/u.test(phrase.replace(/[\x00-\x7f]/g, ''))) return 'en'
  return null
}

export function normalizeNote(note) {
  if (!note || typeof note !== 'object' || !note.id) {
    return null
  }

  const createdAt = typeof note.createdAt === 'string' ? note.createdAt : getNow()
  const updatedAt = typeof note.updatedAt === 'string' ? note.updatedAt : createdAt

  return {
    id: String(note.id),
    source: typeof note.source === 'string' ? note.source : 'manual',
    sourceId: note.sourceId == null ? null : String(note.sourceId),
    sourceLanguage: Object.hasOwn(noteLanguages, note.sourceLanguage) ? note.sourceLanguage
      : note.sourceLanguage === undefined && ['default', 'llm'].includes(note.source) ? phraseLanguage(note.phrase ?? '') : null,
    folderId: typeof note.folderId === 'string' ? note.folderId : null,
    title: typeof note.title === 'string' ? note.title : '',
    phrase: typeof note.phrase === 'string' ? note.phrase : '',
    parts: Array.isArray(note.parts)
      ? note.parts.map(normalizePart).filter(Boolean)
      : [],
    translation: typeof note.translation === 'string' ? note.translation : '',
    explanations: Array.isArray(note.explanations)
      ? note.explanations.map(normalizeExplanation).filter(Boolean)
      : [],
    text: typeof note.text === 'string' ? note.text : '',
    createdAt,
    updatedAt
  }
}

export function readNotes() {
  if (typeof window === 'undefined') {
    return { notes: [], error: false }
  }

  try {
    const rawNotes = window.localStorage.getItem(NOTES_STORAGE_KEY)
    const parsedNotes = rawNotes === null ? [] : JSON.parse(rawNotes)

    if (!Array.isArray(parsedNotes)) return { notes: [], error: true }
    const notes = parsedNotes.map(normalizeNote)
    if (notes.some(note => note === null)) return { notes: [], error: true }
    return { notes, error: false }
  } catch {
    return { notes: [], error: true }
  }
}

export function writeNotes(notes) {
  if (typeof window === 'undefined') {
    return false
  }

  try {
    window.localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes))
    return true
  } catch {
    return false
  }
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
