import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { CANVASES_STORAGE_KEY, emptyCanvas, normalizeCanvas, serializeCanvases } from './canvasStore.js'
import { createCanvasDocument, createFolder, EXPLORER_STORAGE_KEY } from './explorerStore.js'
import { createManualNote, normalizeNote, NOTES_STORAGE_KEY } from './noteStore.js'
import { getNoteLinkTitle } from './wikiLinks.js'
import { isLanguageCanvas, isLanguageFolder, languageForFolder, languageForNote, noteLanguages } from './noteLanguages.js'

const format = 'qwq-notes'
const manifestPath = 'manifest.json'
const maxBytes = 32 * 1024 * 1024
const maxEntries = 3000

function check(condition) {
  if (!condition) throw new Error('Invalid notes archive')
}

function pathParts(path) {
  const parts = path.replace(/\/$/, '').split('/')
  check(parts.length <= 32)
  for (const part of parts) {
    check(part && part !== '.' && part !== '..' && !/[\\:]/.test(part))
    for (const char of part) check(char >= ' ')
  }
  return parts
}

function safeName(name) {
  const chars = Array.from(name, char => char < ' ' || /[<>:"/\\|?*]/.test(char) ? '_' : char)
  const clean = chars.join('').trim().replace(/[. ]+$/, '').slice(0, 100)
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(clean) ? '_' + clean : clean || 'Untitled'
}

export function exportNotes(notes, explorer, canvases) {
  const files = Object.create(null)
  const used = new Set([manifestPath])
  const folderPaths = new Map([[null, '']])
  const folders = new Map(explorer.folders.map(folder => [folder.id, folder]))

  function uniquePath(parent, name, extension = '') {
    const base = parent + safeName(name)
    let path = base + extension
    for (let suffix = 2; used.has(path.toLowerCase()); suffix++) path = base + ' (' + suffix + ')' + extension
    used.add(path.toLowerCase())
    return path
  }

  function folderPath(id, ancestors = new Set()) {
    if (folderPaths.has(id)) return folderPaths.get(id)
    if (!folders.has(id) || ancestors.has(id)) return ''
    const folder = folders.get(id)
    const parent = folderPath(folder.parentId, new Set([...ancestors, id]))
    const path = uniquePath(parent, folder.name) + '/'
    folderPaths.set(id, path)
    files[path] = new Uint8Array()
    return path
  }

  explorer.folders.forEach(folder => folderPath(folder.id))
  const noteRecords = notes.map(({ text, ...note }) => {
    const path = uniquePath(folderPath(note.folderId), getNoteLinkTitle({ ...note, text }), '.md')
    files[path] = strToU8(text || note.phrase)
    return { ...note, folderId: folders.has(note.folderId) ? note.folderId : null, path, phraseOnly: !text && Boolean(note.phrase) }
  })
  const canvasRecords = explorer.canvases.map(canvas => {
    const path = uniquePath(folderPath(canvas.folderId), canvas.name || 'English canvas', '.canvas.json')
    files[path] = strToU8(JSON.stringify(canvases[canvas.id] ?? emptyCanvas()))
    return { ...canvas, folderId: folders.has(canvas.folderId) ? canvas.folderId : null, path }
  })
  files[manifestPath] = strToU8(JSON.stringify({ format, version: 1, folders: explorer.folders, notes: noteRecords, canvases: canvasRecords }))
  check(Object.keys(files).length <= maxEntries)
  check(Object.values(files).reduce((total, file) => total + file.length, 0) <= maxBytes)
  return zipSync(files, { level: 0 })
}

function readBackup(manifest, files) {
  check(manifest?.format === format && manifest.version === 1)
  check([manifest.folders, manifest.notes, manifest.canvases].every(Array.isArray))
  const ids = new Set()
  const paths = new Set([manifestPath])
  for (const item of [...manifest.folders, ...manifest.notes, ...manifest.canvases]) {
    check(typeof item?.id === 'string' && item.id && !ids.has(item.id))
    ids.add(item.id)
  }
  function payload(path) {
    check(typeof path === 'string' && !paths.has(path) && Object.hasOwn(files, path) && !path.endsWith('/'))
    paths.add(path)
    return strFromU8(files[path])
  }
  const folderIds = new Set(manifest.folders.map(folder => folder.id))
  for (const folder of manifest.folders) {
    check(typeof folder.name === 'string' && (folder.parentId === null || folderIds.has(folder.parentId)))
  }
  const notes = manifest.notes.map(({ path, phraseOnly, ...metadata }) => {
    const text = payload(path)
    check(metadata.folderId === null || folderIds.has(metadata.folderId))
    const note = normalizeNote({ ...metadata, text: phraseOnly && text === metadata.phrase ? '' : text })
    check(note)
    return note
  })
  const canvases = manifest.canvases.map(({ path, ...canvas }) => {
    check(typeof canvas.name === 'string' && (canvas.folderId === null || folderIds.has(canvas.folderId)))
    const raw = JSON.parse(payload(path))
    check(Array.isArray(raw?.nodes) && Array.isArray(raw?.edges))
    const board = normalizeCanvas(raw)
    check(board.nodes.length === raw.nodes.length && board.edges.length === raw.edges.length)
    return { ...canvas, board }
  })
  check(Object.keys(files).every(path => paths.has(path) || path.endsWith('/')))
  return { folders: manifest.folders, notes, canvases }
}

function collectEntry(entry, path, add) {
  if (entry.isFile) return new Promise((resolve, reject) => {
    entry.file(file => { try { add(path, file); resolve() } catch (error) { reject(error) } }, reject)
  })
  add(path + '/')
  const reader = entry.createReader()
  return new Promise((resolve, reject) => {
    const next = () => reader.readEntries(async children => {
      try {
        if (!children.length) return resolve()
        for (const child of children) await collectEntry(child, path + '/' + child.name, add)
        next()
      } catch (error) { reject(error) }
    }, reject)
    next()
  })
}

export async function readNotesDrop(dataTransfer) {
  // Capture all drag handles before the browser closes the drop event.
  const entries = Array.from(dataTransfer.items ?? [], item => item.webkitGetAsEntry?.()).filter(Boolean)
  const loose = Array.from(dataTransfer.files)
  const inputs = []
  let count = 0
  let inputBytes = 0
  let expandedBytes = 0
  function account() {
    count++
    check(count <= maxEntries && inputBytes <= maxBytes && expandedBytes <= maxBytes)
  }
  function add(path, file) {
    pathParts(path)
    inputBytes += file?.size ?? 0
    account()
    inputs.push({ path, file })
  }
  for (const file of entries.length ? [] : loose) add(file.name, file)
  for (const entry of entries) await collectEntry(entry, entry.name, add)
  const sources = []
  const markdown = []
  const unsupported = []
  for (const { path, file } of inputs) {
    if (!file || /\.md$/i.test(path)) {
      expandedBytes += file?.size ?? 0
      check(expandedBytes <= maxBytes)
      markdown.push({ path, text: file ? await file.text() : null })
    } else if (/\.zip$/i.test(path)) {
      const seen = new Set()
      const files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
        filter: ({ name, originalSize }) => {
          pathParts(name)
          check(name !== '__proto__' && !seen.has(name))
          seen.add(name)
          expandedBytes += originalSize
          account()
          return true
        }
      })
      const decoded = Object.assign(Object.create(null), files)
      const manifest = Object.hasOwn(decoded, manifestPath) ? JSON.parse(strFromU8(decoded[manifestPath])) : null
      if (manifest?.format === format) {
        sources.push(readBackup(manifest, decoded))
      } else {
        for (const [name, content] of Object.entries(decoded)) {
          if (name.endsWith('/') || /\.md$/i.test(name)) {
            markdown.push({ path: name, text: name.endsWith('/') ? null : strFromU8(content) })
          } else unsupported.push(name)
        }
      }
    } else unsupported.push(path)
  }
  return { sources, markdown, unsupported }
}

const equal = (first, second) => JSON.stringify(first) === JSON.stringify(second)
function noteContent(note) {
  const content = { ...note }
  delete content.id
  delete content.title
  delete content.createdAt
  delete content.updatedAt
  return content
}
const titleKey = title => title.toLocaleLowerCase()

export function planNotesImport(input, notes, explorer, canvases, destination = null) {
  const next = {
    notes: [...notes],
    explorer: { ...explorer, folders: [...explorer.folders], canvases: [...explorer.canvases] },
    canvases: { ...canvases }
  }
  const additions = { folders: [], notes: [], canvases: [] }
  const notePreviews = []
  const duplicates = []
  function ensureFolder(name, parentId, label, claimed = new Set()) {
    const existing = next.explorer.folders.find(folder =>
      folder.parentId === parentId && folder.name === name && !claimed.has(folder.id))
    if (existing) return existing.id
    const folder = createFolder(name, parentId)
    next.explorer.folders.push(folder)
    additions.folders.push(label)
    return folder.id
  }
  function addNote(note, parentPath, claimed = new Set()) {
    const title = getNoteLinkTitle(note) || 'Untitled'
    const key = titleKey(title)
    const siblings = next.notes.filter(item => item.folderId === note.folderId)
    const byTitle = siblings.map(item => [titleKey(getNoteLinkTitle(item) || 'Untitled'), item])
    const matches = ([name, item]) => !claimed.has(item.id)
      && (name === key || name.match(/^(.*) \(([2-9]|[1-9]\d+)\)$/)?.[1] === key)
      && equal(noteContent(item), noteContent(note))
    const existing = (byTitle.find(entry => entry[1].id === note.id && matches(entry)) ?? byTitle.find(matches))?.[1]
    if (existing) {
      duplicates.push(parentPath + (getNoteLinkTitle(existing) || title))
      return existing.id
    }
    const occupied = new Set(byTitle.map(([name]) => name))
    let finalTitle = title
    for (let suffix = 2; occupied.has(titleKey(finalTitle)); suffix++) {
      finalTitle = `${title} (${suffix})`
    }
    if (finalTitle !== title) note.title = finalTitle
    if (next.notes.some(item => item.id === note.id)) note.id = createManualNote().id
    next.notes.push(note)
    additions.notes.push(parentPath + finalTitle)
    notePreviews.push({
      title: finalTitle,
      folder: parentPath.replace(/\/$/, ''),
      excerpt: (note.text.trim() || note.phrase).slice(0, 360)
    })
    return note.id
  }
  function folderForPath(parts) {
    return parts.reduce((parent, name, i) => ensureFolder(name, parent, parts.slice(0, i + 1).join('/')), destination)
  }

  for (const { path, text } of input.markdown) {
    const parts = pathParts(path)
    if (text === null) folderForPath(parts)
    else {
      const title = parts.pop().replace(/\.md$/i, '')
      const parentPath = parts.length ? parts.join('/') + '/' : ''
      addNote(createManualNote(text, title, folderForPath(parts)), parentPath)
    }
  }

  for (const source of input.sources) {
    const folders = new Map(source.folders.map(folder => [folder.id, folder]))
    const claimed = new Set()
    const folderIds = new Map([[null, null]])
    const folderLabels = new Map([[null, '']])
    function mapFolder(id, ancestors = new Set()) {
      if (folderIds.has(id)) return folderIds.get(id)
      check(folders.has(id) && ancestors.size < 32 && !ancestors.has(id))
      const folder = folders.get(id)
      const parent = mapFolder(folder.parentId, new Set([...ancestors, id]))
      const label = folderLabels.get(folder.parentId) + folder.name + '/'
      folderLabels.set(id, label)
      const mapped = isLanguageFolder(id) && next.explorer.folders.some(item => item.id === id)
        ? id : ensureFolder(folder.name, parent, label, claimed)
      claimed.add(mapped)
      folderIds.set(id, mapped)
      return mapped
    }
    source.folders.forEach(folder => mapFolder(folder.id))
    const claimedNotes = new Set()
    const noteIds = new Map(source.notes.map(note => {
      let folderId = mapFolder(note.folderId)
      let label = folderLabels.get(note.folderId)
      const workspace = languageForNote(note)
      if (note.sourceLanguage && languageForFolder(folderId, next.explorer.folders) !== workspace) {
        const language = noteLanguages[workspace]
        if (!language) {
          folderId = null
          label = ''
        } else if (next.explorer.folders.some(folder => folder.id === language.phrases)) {
          folderId = language.phrases
          label = language.name + '/Phrases/'
        }
      }
      const id = addNote({ ...note, folderId }, label, claimedNotes)
      claimedNotes.add(id)
      return [note.id, id]
    }))
    const claimedCanvases = new Set()
    for (const { board, ...canvas } of source.canvases) {
      const folderId = mapFolder(canvas.folderId)
      const mapped = {
        ...board,
        nodes: board.nodes.map(node => node.type === 'note'
          ? { ...node, noteId: noteIds.get(node.noteId) ?? ('missing:' + node.noteId.replace(/^(missing:)+/, '')) }
          : node)
      }
      const name = canvas.name || 'English canvas'
      const existing = next.explorer.canvases.find(item =>
        !claimedCanvases.has(item.id) && item.folderId === folderId && (item.name || 'English canvas') === name
        && equal(next.canvases[item.id] ?? emptyCanvas(), mapped))
      if (existing) {
        claimedCanvases.add(existing.id)
        duplicates.push(folderLabels.get(canvas.folderId) + name)
        continue
      }
      if (isLanguageCanvas(canvas.id) && next.explorer.canvases.some(item => item.id === canvas.id)
        && equal(next.canvases[canvas.id] ?? emptyCanvas(), emptyCanvas())) {
        next.canvases[canvas.id] = mapped
        claimedCanvases.add(canvas.id)
        additions.canvases.push(folderLabels.get(canvas.folderId) + name)
        continue
      }
      const document = createCanvasDocument(name, folderId)
      claimedCanvases.add(document.id)
      next.explorer.canvases.push(document)
      next.canvases[document.id] = mapped
      additions.canvases.push(folderLabels.get(canvas.folderId) + name)
    }
  }
  return { next, additions, notePreviews, duplicates, unsupported: input.unsupported ?? [] }
}

export function saveNotesSnapshot(next, saved = {}) {
  const storage = window.localStorage
  const values = []
  const rawNotes = next.notes !== saved.notes ? JSON.stringify(next.notes) : undefined
  if (rawNotes !== undefined) values.push([NOTES_STORAGE_KEY, rawNotes])
  if (next.explorer !== saved.explorer) values.push([EXPLORER_STORAGE_KEY, JSON.stringify(next.explorer)])
  if (next.canvases !== saved.canvases) values.push([CANVASES_STORAGE_KEY, serializeCanvases(next.canvases)])
  const previous = values.map(([key]) => [key, storage.getItem(key)])
  let written = 0
  try {
    for (const [key, value] of values) {
      storage.setItem(key, value)
      written++
    }
  } catch (error) {
    for (const [key, value] of previous.slice(0, written).reverse()) {
      if (value === null) storage.removeItem(key)
      else storage.setItem(key, value)
    }
    throw error
  }
  return rawNotes
}
