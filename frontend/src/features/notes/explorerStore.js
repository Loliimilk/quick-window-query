import { CANVAS_DOCUMENT_ID } from './workspaceStore.js'
import { noteLanguages } from './noteLanguages.js'
import { readCanvases } from './canvasStore.js'

export const EXPLORER_STORAGE_KEY = 'qwq.notes.explorer.v1'

function createId(prefix) {
  return `${prefix}-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`}`
}

export function createFolder(name, parentId = null) {
  return { id: createId('folder'), name: name.trim(), parentId }
}

export function createCanvasDocument(name, folderId = null) {
  return { id: createId('canvas'), name: name.trim(), folderId }
}

export function normalizeExplorer(value) {
  let folders = Array.isArray(value?.folders) ? value.folders
    .filter(folder => folder && typeof folder.id === 'string' && typeof folder.name === 'string')
    .map(folder => ({ id: folder.id, name: folder.name, parentId: folder.parentId ?? null })) : []
  const builtInFolders = Object.values(noteLanguages).flatMap(language => [
    { id: language.root, name: language.name, parentId: null },
    { id: language.phrases, name: 'Phrases', parentId: language.root },
    { id: language.personal, name: 'Personal notes', parentId: language.root }
  ])
  folders = [...builtInFolders, ...folders.filter(folder => !builtInFolders.some(item => item.id === folder.id))]
  const folderIds = new Set(folders.map(folder => folder.id))
  let canvases = Array.isArray(value?.canvases) ? value.canvases
    .filter(canvas => canvas && typeof canvas.id === 'string' && typeof canvas.name === 'string')
    .map(canvas => ({ id: canvas.id, name: canvas.id === CANVAS_DOCUMENT_ID && canvas.name === 'English canvas' ? '' : canvas.name, folderId: folderIds.has(canvas.folderId) ? canvas.folderId : null })) : []
  const mainCanvases = Object.values(noteLanguages).map(language => ({ id: language.canvas, name: 'Canvas', folderId: language.root }))
  canvases = [...mainCanvases, ...canvases.filter(canvas => !mainCanvases.some(item => item.id === canvas.id))]
  return {
    folders: folders.map(folder => ({ ...folder, parentId: folderIds.has(folder.parentId) && folder.parentId !== folder.id ? folder.parentId : null })),
    canvases,
    activeFolderId: folderIds.has(value?.activeFolderId) ? value.activeFolderId : null
  }
}

function validDocuments(items) {
  return Array.isArray(items) && items.every(item =>
    typeof item?.id === 'string' && item.id && typeof item.name === 'string'
  ) && new Set(items.map(item => item.id)).size === items.length
}

export function readExplorer(canvases = readCanvases()) {
  const raw = window.localStorage.getItem(EXPLORER_STORAGE_KEY)
  const saved = raw === null ? null : JSON.parse(raw)
  if (raw !== null && (!validDocuments(saved?.folders) || !validDocuments(saved?.canvases))) {
    throw new Error('Invalid notebook explorer')
  }
  const explorer = normalizeExplorer(saved)
  const legacyDocument = explorer.canvases.find(canvas => canvas.id === CANVAS_DOCUMENT_ID)
  explorer.canvases = explorer.canvases.filter(canvas => canvas.id !== CANVAS_DOCUMENT_ID)
  if (canvases[CANVAS_DOCUMENT_ID]?.nodes.length) {
    explorer.canvases.push({ id: CANVAS_DOCUMENT_ID, name: legacyDocument?.name ?? '', folderId: noteLanguages.en.root })
  }
  return explorer
}
