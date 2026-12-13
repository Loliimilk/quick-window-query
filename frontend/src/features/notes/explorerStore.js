import { CANVAS_DOCUMENT_ID } from './workspaceStore.js'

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
  const folders = Array.isArray(value?.folders) ? value.folders
    .filter(folder => folder && typeof folder.id === 'string' && typeof folder.name === 'string')
    .map(folder => ({ id: folder.id, name: folder.name, parentId: folder.parentId ?? null })) : []
  const folderIds = new Set(folders.map(folder => folder.id))
  const canvases = Array.isArray(value?.canvases) ? value.canvases
    .filter(canvas => canvas && typeof canvas.id === 'string' && typeof canvas.name === 'string')
    .map(canvas => ({ id: canvas.id, name: canvas.id === CANVAS_DOCUMENT_ID && canvas.name === 'English canvas' ? '' : canvas.name, folderId: folderIds.has(canvas.folderId) ? canvas.folderId : null })) : []
  if (!canvases.some(canvas => canvas.id === CANVAS_DOCUMENT_ID)) {
    canvases.unshift({ id: CANVAS_DOCUMENT_ID, name: '', folderId: null })
  }
  return {
    folders: folders.map(folder => ({ ...folder, parentId: folderIds.has(folder.parentId) && folder.parentId !== folder.id ? folder.parentId : null })),
    canvases,
    activeFolderId: folderIds.has(value?.activeFolderId) ? value.activeFolderId : null
  }
}

export function readExplorer() {
  try {
    return normalizeExplorer(JSON.parse(window.localStorage.getItem(EXPLORER_STORAGE_KEY) ?? 'null'))
  } catch {
    return normalizeExplorer(null)
  }
}

export function writeExplorer(explorer) {
  try {
    window.localStorage.setItem(EXPLORER_STORAGE_KEY, JSON.stringify(normalizeExplorer(explorer)))
    return true
  } catch {
    return false
  }
}
