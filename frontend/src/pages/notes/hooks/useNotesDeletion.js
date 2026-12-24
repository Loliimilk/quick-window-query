import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getNoteTitle } from '../../../features/notes/noteSelectors.js'
import { isLanguageCanvas, isLanguageFolder } from '../../../features/notes/noteLanguages.js'
import { planFileDeletion, planFolderDeletion } from '../../../features/notes/folderDeletion.js'

export function useNotesDeletion(state, applySnapshot) {
  const { t } = useTranslation()
  const { notes, explorer } = state
  const [request, setRequest] = useState(null)

  function requestDelete(kind, id) {
    if (kind === 'files') {
      setRequest({ kind, ids: id })
      return
    }
    if (kind === 'note') {
      const note = notes.find(item => item.id === id)
      if (note) setRequest({ kind, id, name: getNoteTitle(note, t) })
      return
    }
    if (kind === 'folder') {
      const folder = explorer.folders.find(item => item.id === id)
      if (folder && !isLanguageFolder(id)) setRequest({ kind, id, name: folder.name })
      return
    }
    const canvas = explorer.canvases.find(item => item.id === id)
    if (canvas && !isLanguageCanvas(id)) {
      setRequest({ kind, id, name: canvas.name || t('pages.notes.canvasDocument') })
    }
  }

  if (!request) return { requestDelete, dialog: null }

  const folder = request.kind === 'folder'
  const group = request.kind === 'files'
  const batch = folder
    ? planFolderDeletion(request.id, state)
    : planFileDeletion(group ? request.ids : [request.id], state)
  const hasContents = folder && batch && Object.values(batch.counts).some(count => count > 0)

  async function confirmDelete() {
    if (await applySnapshot(batch)) setRequest(null)
    else setRequest(current => current && { ...current, error: true })
  }

  const dialog = {
    title: group ? t('pages.notes.deleteSelected') : t('pages.notes.deleteNamed', { name: request.name }),
    message: group
      ? t('pages.notes.deleteWarning.files', { count: batch.count })
      : t('pages.notes.deleteWarning.' + (hasContents ? 'folderContents' : request.kind)),
    delayed: group || folder,
    error: request.error ? t('pages.notes.deleteFailed') : null,
    onClose: () => setRequest(null),
    onConfirm: batch && (folder || batch.count) ? confirmDelete : null
  }
  return { requestDelete, dialog, dialogKey: request.id ?? 'files' }
}
