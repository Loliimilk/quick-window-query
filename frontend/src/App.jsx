import { useEffect, useState } from 'react'
import './App.css'
import './pages/pages.css'

import Sidebar from './components/Sidebar/Sidebar.jsx'

import CapturePage from './pages/capture/CapturePage.jsx'
import Dictionary from './pages/dictionary/dictionary.jsx'
import NotePage from './pages/note/NotePage.jsx'
import Settings from './pages/settings/settings.jsx'
import { useNotes } from './features/notes/useNotes.js'
import { readSettings, syncCaptureInterval } from './features/settings/settingsStore.js'

function App() {
  const [activeTab, setActiveTab] = useState('logo')
  const [openedNoteId, setOpenedNoteId] = useState(null)

  useEffect(() => {
    syncCaptureInterval(readSettings().captureIntervalSeconds).catch(() => {})
  }, [])

  const {
    notes,
    saveError,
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
      case 'note':      return (
        <NotePage
          notes={notes}
          saveError={saveError}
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
        {renderPage()}
      </main>
    </div>
  )
}

export default App
