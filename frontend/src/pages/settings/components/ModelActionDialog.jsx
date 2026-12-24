import { useEffect, useState } from 'react'
import ModalDialog from '../../../components/Dialog/ModalDialog.jsx'
import DeleteButton from '../../../components/Dialog/DeleteButton.jsx'
import { modelDisplayName } from '../../../features/settings/modelCatalog.js'

export default function ModelActionDialog({ model, action, onClose, onConfirm, locale, t }) {
  const [spaceCheck, setSpaceCheck] = useState({ status: 'checking' })
  const [spaceCheckAttempt, setSpaceCheckAttempt] = useState(0)
  const modelName = modelDisplayName(model, t)
  const technicalName = model.label
  const actionKey = action === 'delete' ? 'delete' : 'install'
  const confirmationName = model.tier
    ? t(`pages.settings.hardware.modelTiers.${model.tier}Accusative`)
    : modelName

  useEffect(() => {
    if (action !== 'download') return
    let active = true
    fetch('/api/llm/models', { cache: 'no-store', signal: AbortSignal.timeout(6000) }).then(response => {
      if (!response.ok) throw new Error('Disk space check failed')
      return response.json()
    }).then(data => {
      const free = data?.free_bytes
      const required = data?.required_bytes?.[model.value]
      if (!Number.isSafeInteger(free) || free < 0 || !Number.isSafeInteger(required) || required <= 0) {
        throw new Error('Invalid disk space data')
      }
      if (active) {
        setSpaceCheck({ status: 'checked', free, required, drive: data.storage_drive })
      }
    }).catch(() => {
      if (active) setSpaceCheck({ status: 'error' })
    })
    return () => { active = false }
  }, [action, model.value, spaceCheckAttempt])

  const isDownload = action === 'download'
  const spaceChecked = spaceCheck.status === 'checked'
  const missingBytes = spaceChecked ? Math.max(0, spaceCheck.required - spaceCheck.free) : 0
  const spaceReady = spaceChecked && missingBytes === 0
  const freeGiB = spaceChecked
    ? (spaceCheck.free / 1024 ** 3).toLocaleString(locale, { maximumFractionDigits: 1 })
    : null

  const retrySpaceCheck = () => {
    setSpaceCheck({ status: 'checking' })
    setSpaceCheckAttempt(attempt => attempt + 1)
  }

  return (
    <ModalDialog
      className="settings-model-confirm"
      titleId="model-confirm-title"
      descriptionId="model-confirm-description"
      onDismiss={onClose}
      dismissOnBackdrop
    >
      <h2 id="model-confirm-title">{t(`pages.settings.modelFiles.${actionKey}Title`, { model: confirmationName })}</h2>
      <p id="model-confirm-description">{isDownload && spaceChecked && spaceCheck.drive
        ? t('pages.settings.modelFiles.installDrive', { drive: spaceCheck.drive, amount: freeGiB })
        : t(`pages.settings.modelFiles.${actionKey}Description`, { model: modelName, technicalName })}</p>
      {isDownload && spaceCheck.status === 'error' && <p role="alert">{t('pages.settings.modelFiles.spaceUnknown')}</p>}
      {isDownload && missingBytes > 0 && <p role="alert">{t('pages.settings.modelFiles.freeSpace', { amount: (Math.ceil(missingBytes / 1024 ** 3 * 10) / 10).toLocaleString(locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 }) })}</p>}
      <footer>
        {isDownload ? (
          <button type="button" className="settings-model-confirm-action is-download" disabled={!spaceReady} onClick={onConfirm}>
            {t(spaceReady ? 'pages.settings.modelFiles.download'
              : spaceCheck.status === 'checking' ? 'pages.settings.modelFiles.checking' : 'pages.settings.modelFiles.unavailable')}
          </button>
        ) : (
          <DeleteButton className="settings-model-confirm-action is-delete" delayed onConfirm={onConfirm}>
            {t('pages.settings.modelFiles.delete')}
          </DeleteButton>
        )}
        {isDownload && spaceCheck.status === 'error' && (
          <button type="button" className="settings-model-confirm-cancel" onClick={retrySpaceCheck}>
            {t('pages.settings.hardware.retry')}
          </button>
        )}
        <button type="button" className="settings-model-confirm-cancel" onClick={onClose} data-initial-focus>
          {t('pages.settings.modelFiles.keep')}
        </button>
      </footer>
    </ModalDialog>
  )
}
