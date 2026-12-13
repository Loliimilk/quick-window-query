import { useEffect, useState } from 'react'
import './App.css'
import './pages/pages.css'

import Sidebar from './components/Sidebar/Sidebar.jsx'

import CapturePage from './pages/capture/CapturePage.jsx'
import Dictionary from './pages/dictionary/dictionary.jsx'
import NotePage from './pages/note/NotePage.jsx'
import Settings from './pages/settings/settings.jsx'
import { useNotes } from './features/notes/useNotes.js'
import { useTranslation } from 'react-i18next'
import { readSettings, syncCaptureInterval } from './features/settings/settingsStore.js'

function App() {
  const { t } = useTranslation()
  const [activeTab, setActiveTab] = useState('logo')
  const [openedNoteId, setOpenedNoteId] = useState(null)

  useEffect(() => {
    syncCaptureInterval(readSettings().captureIntervalSeconds).catch(() => {})
  }, [])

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
    handleDeleteNote,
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
          onDeleteNote={handleDeleteNote}
          onReorderNote={handleReorderNote}
        />
      )
      case 'settings':  return <Settings />
      default:          return <CapturePage onAddPhraseToNotes={addPhraseToNotes} />
    }
  }

  return (
    <div className='app'>
      <Sidebar activeTab={activeTab} onChange={changeActiveTab} />
      <main className='content'>
        {readError && <div role="alert" style={{ padding: 16, background: '#382a28', color: '#f2d3cf' }}><span>{t('pages.notes.readError')}</span> <button type="button" onClick={retryRead}>{t('pages.notes.retryRead')}</button></div>}
        {renderPage()}
      </main>
    </div>
  )
}

export default App
