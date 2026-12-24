import { useTranslation } from 'react-i18next'
import './Sidebar.css'

import captureIcon from '../../assets/capture.svg'
import notesIcon from '../../assets/notes.svg'
import dictionaryIcon from '../../assets/dictionary.svg'
import settingsIcon from '../../assets/settings.svg'

const tabs = [
  { id: 'logo', icon: captureIcon, translationKey: 'navigation.home' },
  { id: 'note', icon: notesIcon, translationKey: 'navigation.notes' },
  { id: 'directory', icon: dictionaryIcon, translationKey: 'navigation.dictionary' },
  { id: 'settings', icon: settingsIcon, translationKey: 'navigation.settings' },
]

function Sidebar({ activeTab, onChange }) {
  const { t } = useTranslation()

  return (
    <div className="leftSide">
      {tabs.map(tab => {
        const label = tab.translationKey ? t(tab.translationKey) : tab.label

        return (
          <button
            key={tab.id}
            type="button"
            className={`buttonSideElements ${activeTab === tab.id ? 'active' : ''}`}
            id={`button${tab.id}`}
            onClick={() => onChange?.(tab.id)}
            aria-label={label}
            title={label}
          >
            {tab.icon ? (
              <img src={tab.icon} alt="" aria-hidden="true" className="imgButton" />
            ) : (
              tab.label
            )}
          </button>
        )
      })}
    </div>
  )
}

export default Sidebar
