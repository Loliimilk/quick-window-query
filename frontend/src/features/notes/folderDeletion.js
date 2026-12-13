import { removeNotesFromCanvas } from './canvasStore.js'
import { isLanguageCanvas, isLanguageFolder } from './noteLanguages.js'
import { removeDocumentFromWorkspace } from './workspaceStore.js'

export function planFolderDeletion(id, { notes, explorer, canvases, workspace }) {
  const folder = explorer.folders.find(item => item.id === id)
  if (!folder || isLanguageFolder(id)) return null

  const childrenByParent = new Map()
  for (const child of explorer.folders) {
    const children = childrenByParent.get(child.parentId) ?? []
    children.push(child.id)
    childrenByParent.set(child.parentId, children)
  }
  const folderIds = new Set([id])
  for (const folderId of folderIds) {
    for (const childId of childrenByParent.get(folderId) ?? []) {
      if (isLanguageFolder(childId)) return null
      folderIds.add(childId)
    }
  }

  const noteIds = new Set(notes.filter(note => folderIds.has(note.folderId)).map(note => note.id))
  const canvasIds = new Set(explorer.canvases.filter(canvas => folderIds.has(canvas.folderId)).map(canvas => canvas.id))
  return {
    ...planFileDeletion([...noteIds, ...canvasIds], { notes, explorer, canvases, workspace }),
    counts: { folders: folderIds.size - 1, notes: noteIds.size, canvases: canvasIds.size },
    explorer: {
      ...explorer,
      folders: explorer.folders.filter(item => !folderIds.has(item.id)),
      canvases: explorer.canvases.filter(item => !canvasIds.has(item.id)),
      activeFolderId: folderIds.has(explorer.activeFolderId)
        ? (folderIds.has(folder.parentId) ? null : folder.parentId)
        : explorer.activeFolderId
    }
  }
}

export function planFileDeletion(ids, { notes, explorer, canvases, workspace }) {
  const requested = new Set(ids)
  const noteIds = new Set(notes.filter(note => requested.has(note.id)).map(note => note.id))
  const canvasIds = new Set(explorer.canvases
    .filter(canvas => requested.has(canvas.id) && !isLanguageCanvas(canvas.id))
    .map(canvas => canvas.id))
  const documents = [...noteIds, ...canvasIds]
  return {
    count: documents.length,
    notes: notes.filter(note => !noteIds.has(note.id)),
    explorer: { ...explorer, canvases: explorer.canvases.filter(item => !canvasIds.has(item.id)) },
    canvases: Object.fromEntries(Object.entries(canvases)
      .filter(([canvasId]) => !canvasIds.has(canvasId))
      .map(([canvasId, canvas]) => [canvasId, removeNotesFromCanvas(canvas, noteIds)])),
    workspace: documents.reduce(removeDocumentFromWorkspace, workspace)
  }
}
