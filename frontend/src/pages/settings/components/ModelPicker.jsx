import { useRef } from 'react'
import { localLlmModels, modelDisplayName } from '../../../features/settings/modelCatalog.js'
import HardwareSummary from './HardwareSummary.jsx'

export default function ModelPicker({ value, inventory, scan, onChange, onModelAction, locale, t }) {
  const { installedModels, inventoryError, modelJobs, modelProgress, pendingModel } = inventory
  const { hardware, fits, scanState, scanHardware, scanResult } = scan
  const scanMessage = scanResult
    ? t(`pages.settings.hardware.${scanResult.key}`, scanResult.model
      ? { model: modelDisplayName(scanResult.model, t) } : {})
    : ''
  const modelButtonRefs = useRef({})
  const models = localLlmModels
  const isAvailable = model => installedModels?.includes(model.value) ?? false
  const selectableModels = models.filter(isAvailable)
  const tabStopModel = selectableModels.find(model => model.value === value) ?? selectableModels[0]

  const handleModelKeyDown = event => {
    if (event.target.getAttribute('role') !== 'radio') return
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    if (!selectableModels.length) return

    event.preventDefault()
    const currentIndex = selectableModels.findIndex(model => model.value === value)
    const startIndex = currentIndex >= 0 ? currentIndex : 0
    const direction = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1
    const nextIndex = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? selectableModels.length - 1
        : (startIndex + direction + selectableModels.length) % selectableModels.length
    const nextModel = selectableModels[nextIndex]
    onChange(nextModel.value)
    modelButtonRefs.current[nextModel.value]?.focus()
  }

  return (
    <div className="settings-model-picker">
      <div className="settings-model-heading">
        <h2>{t('pages.settings.localModel')}</h2>
      </div>
      <div
        className="settings-model-list"
        role="radiogroup"
        aria-label={t('pages.settings.localModel')}
        onKeyDown={handleModelKeyDown}
      >
        {installedModels === null ? (
          <p className="settings-model-placeholder" role="status">{t(`pages.settings.hardware.${inventoryError ? 'inventoryUnavailable' : 'scanning'}`)}</p>
        ) : <>
        {inventoryError && <p className="settings-model-placeholder is-stale" role="status">{t('pages.settings.hardware.inventoryStale')}</p>}
        {models.map(model => {
          const modelFit = fits.find(item => item.value === model.value)
          const status = modelFit?.fit ?? 'unchecked'
          const available = isAvailable(model)
          const installed = available
          const missing = !available
          const progress = modelProgress[model.value]
          const availability = modelJobs[model.value] === 'checking' ? t('pages.settings.modelFiles.checking')
            : inventoryError && modelJobs[model.value] === 'downloading' ? t('pages.settings.modelFiles.unavailable')
            : modelJobs[model.value] === 'downloading' ? t('pages.settings.modelFiles.downloading')
            : modelJobs[model.value] === 'cancelling' ? t('pages.settings.modelFiles.cancelling')
            : installed && modelFit ? t(`pages.settings.hardware.fit.${modelFit.fit}`)
            : missing ? t('pages.settings.hardware.notInstalled')
            : t('pages.settings.hardware.fit.unchecked')
          return (
            <div className="settings-model-row" key={model.value}>
              <button
                type="button"
                className={`settings-model-card ${available && value === model.value ? 'is-selected' : ''} ${installed ? 'is-installed' : ''} ${missing ? 'is-missing' : ''}`}
                role="radio"
                aria-checked={available && value === model.value}
                disabled={!available}
                tabIndex={tabStopModel?.value === model.value ? 0 : -1}
                ref={node => { modelButtonRefs.current[model.value] = node }}
                onClick={() => onChange(model.value)}
              >
                <span className="settings-radio-mark" aria-hidden="true" />
                <span className="settings-model-name">
                  <strong>{modelDisplayName(model, t)}{model.size && <> <span className="settings-model-size">{model.size}</span></>}</strong>
                </span>
                <span className="settings-model-status">
                  <span className={`settings-model-availability ${installed ? `settings-fit-badge is-${status}` : ''}`}>
                    {availability}
                  </span>
                </span>
              </button>
              {modelJobs[model.value] === 'checking' ? (
                <button type="button" className="settings-model-action is-download" disabled>{t('pages.settings.modelFiles.checking')}</button>
              ) : inventoryError && modelJobs[model.value] === 'downloading' ? (
                <button type="button" className="settings-model-action is-download" disabled={pendingModel !== null} onClick={() => onModelAction(model, 'cancel')}>{t('pages.settings.modelFiles.cancelDownload')}</button>
              ) : modelJobs[model.value] === 'downloading' ? (
                <button type="button" className="settings-model-action is-download is-progress" disabled={pendingModel !== null} onClick={() => onModelAction(model, 'cancel')}
                  aria-label={t('pages.settings.modelFiles.cancelDownload')}
                  style={{ '--download-progress': (progress ?? 0) / 100 }}>
                  <span>{t('pages.settings.modelFiles.cancelProgress', { progress: progress == null ? '' : ` · ${Math.floor(progress)}%` })}</span>
                </button>
              ) : modelJobs[model.value] === 'cancelling' ? (
                <button type="button" className="settings-model-action is-delete" disabled>{t('pages.settings.modelFiles.cancelling')}</button>
              ) : (installed || missing) && (
                <button type="button" className={installed ? 'settings-model-action is-delete' : 'settings-model-action is-download'}
                  disabled={inventoryError || pendingModel !== null}
                  onClick={() => onModelAction(model, installed ? 'delete' : 'download')}
                >
                  {t(`pages.settings.modelFiles.${installed ? 'delete' : 'download'}`)}
                </button>
              )}
            </div>
          )
        })}
        </>}
      </div>
      <HardwareSummary
        hardware={hardware}
        scanState={scanState}
        scanMessage={scanMessage}
        onScan={scanHardware}
        suitability={fits}
        locale={locale}
        t={t}
      />
    </div>
  )
}
