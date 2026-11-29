import { isEmptyMarkdownTemplate } from './markdownTemplates.js'
export { isEmptyMarkdownTemplate } from './markdownTemplates.js'

export function getNoteLinkTitle(note) {
  const explicitTitle = note.title?.trim()
  if (explicitTitle) return explicitTitle

  const phrase = note.phrase?.trim()
  if (phrase) return phrase

  const firstLine = note.text?.trim().split(/\r?\n/, 1)[0] ?? ''
  if (isEmptyMarkdownTemplate(firstLine)) return ''
  return firstLine
    .replace(/^#{1,6}\s+/, '')
    .replace(/^(?:[-+*]|\d+[.)])\s+/, '')
    .trim()
}

export function findLinkedNote(target, notes) {
  const normalizedTarget = target.trim().toLocaleLowerCase()
  return notes.find(note => getNoteLinkTitle(note).toLocaleLowerCase() === normalizedTarget)
}

export function matchFenceStart(line) {
  const match = line.match(/^\s*(`{3,}|~{3,})\s*([\w-]*)/)
  if (!match) return null

  return {
    marker: match[1][0],
    length: match[1].length,
    language: match[2]
  }
}

export function isFenceEnd(line, fence) {
  const match = line.match(/^\s*(`+|~+)\s*$/)
  return Boolean(
    match
    && match[1][0] === fence.marker
    && match[1].length >= fence.length
  )
}

export function getWikiTargets(markdown = '') {
  const targets = []
  let activeFence = null

  for (const line of markdown.split(/\r?\n/)) {
    if (activeFence) {
      if (isFenceEnd(line, activeFence)) activeFence = null
      continue
    }

    const fence = matchFenceStart(line)
    if (fence) {
      activeFence = fence
      continue
    }

    const withoutInlineCode = line.replace(/(`+)[^`]*?\1/g, '')
    for (const match of withoutInlineCode.matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)) {
      targets.push(match[1].trim())
    }
  }

  return targets
}
