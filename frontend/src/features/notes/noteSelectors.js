import { getEmptyMarkdownTemplate } from './markdownTemplates.js'
import { getNoteLinkTitle } from './wikiLinks.js'

export function getNoteTitle(note, t) {
  return getNoteLinkTitle(note) || t('pages.notes.untitled')
}

export function matchesNote(note, query) {
  if (!query) return true
  const haystack = [
    note.title,
    note.phrase,
    note.translation,
    getEmptyMarkdownTemplate(note.text) ? '' : note.text,
    ...(note.explanations ?? []).map(explanation => explanation.description)
  ].join(' ').toLocaleLowerCase()

  return haystack.includes(query.toLocaleLowerCase())
}
