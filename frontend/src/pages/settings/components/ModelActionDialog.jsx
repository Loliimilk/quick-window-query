import { useEffect, useRef, useState } from 'react'
import { modelDisplayName } from '../../../features/settings/modelCatalog.js'

export default function ModelActionDialog({ model, action, onClose, onConfirm, locale, t }) {
  const dialogRef = useRef(null)
  const [spaceCheck, setSpaceCheck] = useState({ status: 'checking' })
  const [spaceCheckAttempt, setSpaceCheckAttempt] = useState(0)
  const delay = action === 'delete' ? 3000 : 0
  const [ready, setReady] = useState(delay === 0)
  const modelName = modelDisplayName(model, t)
  const technicalName = model.label
  const actionKey = action === 'delete' ? 'delete' : 'install'
  const confirmationName = model.tier
    ? t(`pages.settings.hardware.modelTiers.${model.tier}Accusative`)
    : modelName

  useEffect(() => {
    const previousFocus = document.activeElement
    const dialog = dialogRef.current
    dialog.showModal()
    const timer = delay > 0 ? window.setTimeout(() => setReady(true), delay) : null
    return () => {
      if (timer !== null) window.clearTimeout(timer)
      dialog.close()
      previousFocus?.focus?.()
    }
  }, [delay])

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
  const spaceReady = !isDownload || (spaceChecked && missingBytes === 0)
  const freeGiB = spaceChecked
    ? (spaceCheck.free / 1024 ** 3).toLocaleString(locale, { maximumFractionDigits: 1 })
    : null

  const retrySpaceCheck = () => {
    setSpaceCheck({ status: 'checking' })
    setSpaceCheckAttempt(attempt => attempt + 1)
  }

  return (
    <dialog
      ref={dialogRef}
      className="settings-model-confirm"
      aria-labelledby="model-confirm-title"
      aria-describedby="model-confirm-description"
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}
    >
      <h2 id="model-confirm-title">{t(`pages.settings.modelFiles.${actionKey}Title`, { model: confirmationName })}</h2>
      <p id="model-confirm-description">{isDownload && spaceChecked && spaceCheck.drive
        ? t('pages.settings.modelFiles.installDrive', { drive: spaceCheck.drive, amount: freeGiB })
        : t(`pages.settings.modelFiles.${actionKey}Description`, { model: modelName, technicalName })}</p>
      {isDownload && spaceCheck.status === 'error' && <p role="alert">{t('pages.settings.modelFiles.spaceUnknown')}</p>}
      {isDownload && missingBytes > 0 && <p role="alert">{t('pages.settings.modelFiles.freeSpace', { amount: (Math.ceil(missingBytes / 1024 ** 3 * 10) / 10).toLocaleString(locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 }) })}</p>}
      <footer>
        <button type="button" className={`settings-model-confirm-action is-${action}`} disabled={!ready || !spaceReady} onClick={onConfirm}
          style={{ '--delete-delay': `${delay}ms` }}>
          <span>{t(isDownload && !spaceReady
            ? `pages.settings.modelFiles.${spaceCheck.status === 'checking' ? 'checking' : 'unavailable'}`
            : `pages.settings.modelFiles.${action}`)}</span>
        </button>
        {isDownload && spaceCheck.status === 'error' && (
          <button type="button" className="settings-model-confirm-cancel" onClick={retrySpaceCheck}>
            {t('pages.settings.hardware.retry')}
          </button>
        )}
        <button type="button" className="settings-model-confirm-cancel" onClick={onClose} autoFocus>
          {t('pages.settings.modelFiles.keep')}
        </button>
      </footer>
    </dialog>
  )
}
