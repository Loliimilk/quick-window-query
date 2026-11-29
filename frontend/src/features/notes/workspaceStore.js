export const CANVAS_DOCUMENT_ID = 'canvas:english'

const STORAGE_KEY = 'qwq.notes.workspace.v1'

function isDocumentIdValid(id, notes) {
  return id === CANVAS_DOCUMENT_ID || notes.some(note => note.id === id)
}

function defaultDocumentId(notes, preferredNoteId) {
  if (preferredNoteId && notes.some(note => note.id === preferredNoteId)) {
    return preferredNoteId
  }

  return notes.find(note => note.phrase)?.id ?? notes[0]?.id ?? CANVAS_DOCUMENT_ID
}

function normalizePane(pane, notes, fallbackId) {
  const tabs = Array.isArray(pane?.tabs)
    ? [...new Set(pane.tabs.filter(id => isDocumentIdValid(id, notes)))]
    : []
  const nextTabs = tabs.length > 0 ? tabs : (fallbackId ? [fallbackId] : [])
  const activeId = nextTabs.includes(pane?.activeId) ? pane.activeId : nextTabs[0] ?? null

  return { tabs: nextTabs, activeId }
}

export function normalizeWorkspace(value, notes, preferredNoteId = null) {
  const fallbackId = defaultDocumentId(notes, preferredNoteId)
  const source = value && typeof value === 'object' ? value : {}
  const primary = normalizePane(source.primary, notes, fallbackId)
  const secondary = source.secondary
    ? normalizePane(source.secondary, notes, null)
    : null

  return {
    primary,
    secondary: secondary?.tabs.length ? secondary : null,
    activePane: source.activePane === 'secondary' && secondary?.tabs.length ? 'secondary' : 'primary'
  }
}

export function readWorkspace(notes, preferredNoteId = null) {
  if (typeof window === 'undefined') {
    return normalizeWorkspace(null, notes, preferredNoteId)
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    const workspace = normalizeWorkspace(raw ? JSON.parse(raw) : null, notes, preferredNoteId)
    if (!preferredNoteId || !notes.some(note => note.id === preferredNoteId)) return workspace

    const tabs = workspace.primary.tabs.includes(preferredNoteId)
      ? workspace.primary.tabs
      : [...workspace.primary.tabs, preferredNoteId]

    return {
      ...workspace,
      primary: { tabs, activeId: preferredNoteId },
      activePane: 'primary'
    }
  } catch {
    return normalizeWorkspace(null, notes, preferredNoteId)
  }
}

export function writeWorkspace(workspace, notes) {
  if (typeof window === 'undefined') return

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeWorkspace(workspace, notes)))
  } catch {
    return
  }
}

export function updatePane(workspace, paneKey, docId) {
  const pane = workspace[paneKey] ?? { tabs: [], activeId: null }
  const tabs = pane.tabs.includes(docId) ? pane.tabs : [...pane.tabs, docId]

  return {
    ...workspace,
    [paneKey]: { tabs, activeId: docId },
    activePane: paneKey
  }
}

export function removeDocumentFromPane(pane, docId) {
  if (!pane) return null
  const tabs = pane.tabs.filter(id => id !== docId)
  const activeId = pane.activeId === docId ? tabs[Math.max(0, pane.tabs.indexOf(docId) - 1)] ?? tabs[0] ?? null : pane.activeId
  return { tabs, activeId }
}

export function removeDocumentFromWorkspace(workspace, docId) {
  const primary = removeDocumentFromPane(workspace.primary, docId)
  let secondary = removeDocumentFromPane(workspace.secondary, docId)
  if (!secondary?.tabs.length) secondary = null

  return {
    ...workspace,
    primary: primary.tabs.length ? primary : { tabs: [CANVAS_DOCUMENT_ID], activeId: CANVAS_DOCUMENT_ID },
    secondary,
    activePane: workspace.activePane === 'secondary' && !secondary ? 'primary' : workspace.activePane
  }
}
