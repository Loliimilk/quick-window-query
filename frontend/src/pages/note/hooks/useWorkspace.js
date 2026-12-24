import { useEffect, useMemo, useState } from 'react'
import { languageForGraph, noteLanguages } from '../../../features/notes/noteLanguages.js'
import {
  DEFAULT_CANVAS_ID,
  normalizeWorkspace,
  readWorkspace,
  writeWorkspace,
  updatePane,
  removeDocumentFromPane
} from '../../../features/notes/workspaceStore.js'

export function useWorkspace(notes, initialNoteId, explorer, setExplorer) {
  const canvasIds = useMemo(() => explorer.canvases.map(item => item.id), [explorer.canvases])
  const [workspaceState, setWorkspaceState] = useState(() => readWorkspace(notes, initialNoteId, canvasIds))
  const workspace = useMemo(() => normalizeWorkspace(workspaceState, notes, null, canvasIds), [workspaceState, notes, canvasIds])
  const [splitRatio, setSplitRatio] = useState(0.5)
  const [mobileExplorerOpen, setMobileExplorerOpen] = useState(false)

  useEffect(() => {
    writeWorkspace(workspace, notes, canvasIds)
  }, [workspace, notes, canvasIds])

  const openDocument = (documentId, paneKey = null) => {
    setWorkspaceState(current => updatePane(current, paneKey ?? current.activePane, documentId))
    const document = notes.find(note => note.id === documentId)
      ?? explorer.canvases.find(canvas => canvas.id === documentId)
    const graphLanguage = languageForGraph(documentId)
    if (document || graphLanguage) setExplorer(current => ({
      ...current, activeFolderId: document?.folderId ?? noteLanguages[graphLanguage]?.root ?? null
    }))
    setMobileExplorerOpen(false)
  }

  const openBeside = (documentId, sourcePane = workspace.activePane) => {
    const targetPane = sourcePane === 'primary' ? 'secondary' : 'primary'
    openDocument(documentId, targetPane)
  }

  const closeDocument = (documentId, paneKey) => {
    setWorkspaceState(current => {
      const pane = removeDocumentFromPane(current[paneKey], documentId)
      if (paneKey === 'secondary' && !pane?.tabs.length) {
        return { ...current, secondary: null, activePane: 'primary' }
      }
      if (paneKey === 'primary' && !pane?.tabs.length) {
        return {
          ...current,
          primary: { tabs: [DEFAULT_CANVAS_ID], activeId: DEFAULT_CANVAS_ID }
        }
      }
      return { ...current, [paneKey]: pane }
    })
  }

  const closeSecondaryPane = () => {
    setWorkspaceState(current => ({ ...current, secondary: null, activePane: 'primary' }))
  }

  const setActivePane = activePane => setWorkspaceState(current => ({ ...current, activePane }))

  return {
    workspace, setWorkspaceState, splitRatio, setSplitRatio,
    mobileExplorerOpen, setMobileExplorerOpen,
    openDocument, openBeside, closeDocument, closeSecondaryPane, setActivePane
  }
}
