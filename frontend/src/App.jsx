import { useEffect, useState } from 'react'
import './App.css'
import './pages/pages.css'

import Sidebar from './components/Sidebar/Sidebar.jsx'

import CapturePage from './pages/capture/CapturePage.jsx'
import Dictionary from './pages/dictionary/dictionary.jsx'
import NotePage from './pages/note/NotePage.jsx'
import Settings from './pages/settings/settings.jsx'
import { useNotes } from './features/notes/useNotes.js'
import { getLanguageStorageError } from './i18n.js'
import { useTranslation } from 'react-i18next'
import {
  getSettingsStorageStatus,
  readSettings,
  subscribeToSettingsStorageStatus,
  syncCaptureInterval
} from './features/settings/settingsStore.js'

function App() {
  const { t } = useTranslation()
  const [activeTab, setActiveTab] = useState('logo')
  const [layoutDraft, setLayoutDraft] = useState(null)
  const [openedNoteId, setOpenedNoteId] = useState(null)
  const languageError = getLanguageStorageError()
  const [intervalSeconds, setIntervalSeconds] = useState(() => readSettings().captureIntervalSeconds)
  const [captureSyncState, setCaptureSyncState] = useState('syncing')
  const [settingsStorageStatus, setSettingsStorageStatus] = useState(getSettingsStorageStatus)

  useEffect(() => subscribeToSettingsStorageStatus(setSettingsStorageStatus), [])

  useEffect(() => {
    let cancelled = false
    let retryTimer
    let retryDelayMs = 500

    const syncSavedCaptureInterval = async () => {
      try {
        await syncCaptureInterval(intervalSeconds)
        if (!cancelled) setCaptureSyncState('ready')
      } catch {
        if (cancelled) return
        setCaptureSyncState('error')
        retryTimer = window.setTimeout(syncSavedCaptureInterval, retryDelayMs)
        retryDelayMs = Math.min(retryDelayMs * 2, 10000)
      }
    }

    syncSavedCaptureInterval()
    return () => {
      cancelled = true
      window.clearTimeout(retryTimer)
    }
  }, [intervalSeconds])

  const {
    notes,
    readError,
    saveError,
    retrySave,
    retryRead,
    acceptImportedNotes,
    handleAddPhraseToNotes,
    handleCreateNote,
    handleUpdateNote,
    handleReorderNote
  } = useNotes()

  const addPhraseToNotes = (sentence) => {
    setOpenedNoteId(handleAddPhraseToNotes(sentence))
    setActiveTab('note')
  }

  const changeActiveTab = tab => {
    setActiveTab(tab)
    if (tab !== 'note') setOpenedNoteId(null)
  }

  const renderPage = () => {
    switch (activeTab) {
      case 'logo':      return <CapturePage onAddPhraseToNotes={addPhraseToNotes} />
      case 'directory': return <Dictionary />
      case 'note':      return readError ? null : (
        <NotePage
          notes={notes}
          saveError={saveError}
          onRetrySave={retrySave}
          onImportNotes={acceptImportedNotes}
          initialNoteId={openedNoteId}
          onCreateNote={handleCreateNote}
          onUpdateNote={handleUpdateNote}
          layoutDraft={layoutDraft}
          onLayoutDraft={setLayoutDraft}
          onReorderNote={handleReorderNote}
        />
      )
      case 'settings':  return <Settings captureSyncState={captureSyncState} onIntervalChange={setIntervalSeconds} />
      default:          return <CapturePage onAddPhraseToNotes={addPhraseToNotes} />
    }
  }

  return (
    <div className='app'>
      <Sidebar activeTab={activeTab} onChange={changeActiveTab} />
      <main className='content'>
        {languageError && (
          <div className="settings-storage-alert" role="alert">{t(`pages.settings.storage.${languageError}`)}</div>
        )}
        {settingsStorageStatus && (
          <div className={`settings-storage-alert settings-storage-alert--${settingsStorageStatus}`} role="alert">
            {t(`pages.settings.storage.${settingsStorageStatus}`)}
          </div>
        )}
        {readError && <div role="alert" style={{ padding: 16, background: '#382a28', color: '#f2d3cf' }}><span>{t('pages.notes.readError')}</span> <button type="button" onClick={retryRead}>{t('pages.notes.retryRead')}</button></div>}
        {renderPage()}
      </main>
    </div>
  )
}

export default App
