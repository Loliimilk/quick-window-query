import { useMemo, useRef, useState } from 'react'
import { exportNotes, planNotesImport, readNotesDrop } from '../../../features/notes/notesArchive.js'

export function useNotesImport({ notes, explorer, canvases }, applySnapshot) {
  const [importInput, setImportInput] = useState(null)
  const [archiveError, setArchiveError] = useState(null)
  const readingImport = useRef(false)
  const importPreview = useMemo(() => {
    if (!importInput) return null
    try {
      return planNotesImport(importInput, notes, explorer, canvases, explorer.activeFolderId)
    } catch {
      return null
    }
  }, [importInput, notes, explorer, canvases])

  const prepareImport = async data => {
    if (readingImport.current || importInput) return
    readingImport.current = true
    setArchiveError(null)
    try {
      setImportInput(await readNotesDrop(data))
    } catch {
      setArchiveError('invalid')
    } finally {
      readingImport.current = false
    }
  }

  function cancelImport() {
    setImportInput(null)
    setArchiveError(null)
  }

  async function confirmImport() {
    if (!importPreview) return
    if (await applySnapshot(importPreview.next)) cancelImport()
    else setArchiveError('saveFailed')
  }

  const downloadNotes = () => {
    try {
      const archive = exportNotes(notes, explorer, canvases)
      const url = URL.createObjectURL(new Blob([archive], { type: 'application/zip' }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'QwQ Notes.zip'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      setArchiveError('exportFailed')
    }
  }

  const dialog = importInput || archiveError ? {
    plan: importPreview,
    error: archiveError ?? (importPreview ? null : 'invalid'),
    onCancel: cancelImport,
    onConfirm: confirmImport
  } : null

  return { prepareImport, downloadNotes, dialog }
}
