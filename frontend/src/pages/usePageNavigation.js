import { useRef, useState } from 'react'
import CapturePage from './capture/CapturePage.jsx'

const loaders = {
  note: () => import('./notes/NotesPage.jsx'),
  settings: () => import('./settings/SettingsPage.jsx'),
  directory: () => import('./dictionary/DictionaryPage.jsx')
}

export function usePageNavigation() {
  const [page, setPage] = useState({ tab: 'logo', Page: CapturePage })
  const [loadError, setLoadError] = useState(false)
  const latest = useRef(0)

  async function openTab(tab, noteId = null) {
    const request = ++latest.current
    setLoadError(false)
    try {
      // Keep the current screen mounted until the requested page and its CSS are ready.
      const Page = tab === 'logo' ? CapturePage : (await loaders[tab]()).default
      if (request === latest.current) setPage({ tab, Page, noteId })
    } catch {
      if (request === latest.current) setLoadError(true)
    }
  }

  return { ...page, openTab, loadError }
}
