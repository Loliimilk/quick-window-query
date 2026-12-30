import { useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import './App.css'
import './pages/pages.css'
import Sidebar from './components/Sidebar/Sidebar.jsx'
import { usePageNavigation } from './pages/usePageNavigation.js'
import { useNotes } from './features/notes/useNotes.js'
import { useCaptureIntervalSync } from './features/settings/useCaptureIntervalSync.js'
import { getSettingsStorageStatus, subscribeToSettingsStorageStatus } from './features/settings/settingsStore.js'
import { getLanguageStorageError } from './i18n.js'

function StorageAlerts({ readError, retryRead }) {
  const { t } = useTranslation()
  const languageError = getLanguageStorageError()
  const status = useSyncExternalStore(subscribeToSettingsStorageStatus, getSettingsStorageStatus)

  return (
    <>
      {languageError && (
        <div className="settings-storage-alert" role="alert">{t(`pages.settings.storage.${languageError}`)}</div>
      )}
      {status && (
        <div className={`settings-storage-alert settings-storage-alert--${status}`} role="alert">
          {t(`pages.settings.storage.${status}`)}
        </div>
      )}
      {readError && (
        <div role="alert" style={{ padding: 16, background: '#382a28', color: '#f2d3cf' }}>
          <span>{t('pages.notes.readError')}</span> <button type="button" onClick={retryRead}>{t('pages.notes.retryRead')}</button>
        </div>
      )}
    </>
  )
}

export default function App() {
  const { t } = useTranslation()
  const { tab, Page, noteId, openTab, loadError } = usePageNavigation()
  const captureSync = useCaptureIntervalSync()
  const notebook = useNotes()
  const [quickDraft, setQuickDraft] = useState(null)
  const [translationStyle, setTranslationStyle] = useState('auto')
  const [layoutDraft, setLayoutDraft] = useState(null)

  function addPhraseToNotes(sentence) {
    openTab('note', notebook.handleAddPhraseToNotes(sentence))
  }

  return (
    <div className="app">
      <Sidebar activeTab={tab} onChange={openTab} />
      <main className="content">
        <StorageAlerts readError={notebook.readError} retryRead={notebook.retryRead} />
        {loadError && <div role="alert" className="settings-storage-alert">{t('navigation.loadError')}</div>}
        {tab === 'logo' && (
          <Page
            onAddPhraseToNotes={addPhraseToNotes}
            quickDraft={quickDraft}
            onQuickDraft={setQuickDraft}
            translationStyle={translationStyle}
            onStyleChange={setTranslationStyle}
          />
        )}
        {tab === 'directory' && <Page />}
        {tab === 'settings' && <Page {...captureSync} />}
        {tab === 'note' && !notebook.readError && (
          <Page
            notes={notebook.notes}
            initialNoteId={noteId}
            saveError={notebook.saveError}
            onRetrySave={notebook.retrySave}
            onCommitSnapshot={notebook.commitSnapshot}
            onCreateNote={notebook.handleCreateNote}
            onUpdateNote={notebook.handleUpdateNote}
            onReorderNote={notebook.handleReorderNote}
            layoutDraft={layoutDraft}
            onLayoutDraft={setLayoutDraft}
          />
        )}
      </main>
    </div>
  )
}
