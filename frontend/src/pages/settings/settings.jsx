import { useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { readSettings, syncCaptureInterval, writeSettings } from '../../features/settings/settingsStore.js'
import GeneralSettings from './components/GeneralSettings.jsx'
import ModelActionDialog from './components/ModelActionDialog.jsx'
import ModelPicker from './components/ModelPicker.jsx'
import useHardwareScan from './hooks/useHardwareScan.js'
import useModelInventory from './hooks/useModelInventory.js'
import './settings.css'

export default function Settings() {
  const { t, i18n } = useTranslation()
  const [settings, setSettings] = useState(() => readSettings())
  const [modelActionConfirmation, setModelActionConfirmation] = useState(null)
  const [captureSyncState, setCaptureSyncState] = useState('ready')
  const captureSyncRevision = useRef(0)
  const latestSettings = useRef(settings)

  const applyCaptureInterval = useCallback(intervalSeconds => {
    const revision = ++captureSyncRevision.current
    setCaptureSyncState('syncing')
    syncCaptureInterval(intervalSeconds)
      .then(() => {
        if (captureSyncRevision.current === revision) setCaptureSyncState('ready')
      })
      .catch(() => {
        if (captureSyncRevision.current === revision) setCaptureSyncState('error')
      })
  }, [])

  const commitSettings = useCallback(patch => {
    const next = { ...latestSettings.current, ...patch }
    latestSettings.current = next
    setSettings(next)
    writeSettings(next)

    if (patch.captureIntervalSeconds != null) {
      applyCaptureInterval(patch.captureIntervalSeconds)
    }
  }, [applyCaptureInterval])

  const handleModelsLoaded = useCallback((available, preferred) => {
    if (!available.includes(latestSettings.current.localLlmModel)) {
      commitSettings({ localLlmModel: preferred })
    }
  }, [commitSettings])

  const inventory = useModelInventory(handleModelsLoaded)
  const scan = useHardwareScan(inventory.installedModels)
  const { modelActionError, modelJobs, manageModel } = inventory

  function handleModelAction(model, action) {
    if (action === 'cancel') manageModel(model, action)
    else setModelActionConfirmation({ model, action })
  }

  return (
    <div className="pages settings-page">
      <div className="settings-layout">
        <header className="settings-hero">
          <h1>{t('pages.settings.title')}</h1>
        </header>

        <div className="settings-workspace">
          <GeneralSettings
            settings={settings}
            commitSettings={commitSettings}
            captureSyncState={captureSyncState}
          />
          <section className="settings-group settings-processing" aria-label={t('pages.settings.localModel')}>
            <ModelPicker
              value={settings.localLlmModel}
              inventory={inventory}
              scan={scan}
              onModelAction={handleModelAction}
              onChange={localLlmModel => commitSettings({ localLlmModel })}
              locale={i18n.language}
              t={t}
            />
            {(modelActionError || Object.values(modelJobs).includes('failed')) && (
              <p className="settings-inline-error" role="status">{t(`pages.settings.modelFiles.${modelActionError || 'downloadFailed'}`)}</p>
            )}
          </section>
        </div>
      </div>
      {modelActionConfirmation && (
        <ModelActionDialog
          model={modelActionConfirmation.model}
          action={modelActionConfirmation.action}
          onClose={() => setModelActionConfirmation(null)}
          onConfirm={() => {
            const { model, action } = modelActionConfirmation
            setModelActionConfirmation(null)
            manageModel(model, action)
          }}
          t={t}
        />
      )}
    </div>
  )
}
