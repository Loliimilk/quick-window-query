import { useEffect, useRef, useState } from 'react'
import { preferredInstalledModel } from '../../../features/settings/settingsStore.js'
import { readModelCache, writeModelCache } from '../../../features/settings/hardwareCache.js'
import { changeModel, requestModelInventory } from '../../../api/models.js'

function actionError(action, status) {
  if (status === 507) return 'noSpace'
  if (status === 503) return 'connection'
  if (action === 'download' && status === 502) return 'sourceInvalid'
  if (action === 'delete' && status === 409) return 'deleteFailed'
  return 'error'
}

export default function useModelInventory(onModelsLoaded) {
  const [cachedModels] = useState(readModelCache)
  const [installedModels, setInstalledModels] = useState(() => cachedModels?.filter(model => model.available).map(model => model.id) ?? null)
  const [inventoryError, setInventoryError] = useState(false)
  const [modelJobs, setModelJobs] = useState({})
  const [modelProgress, setModelProgress] = useState({})
  const [modelRevision, setModelRevision] = useState(0)
  const [pendingModel, setPendingModel] = useState(null)
  const [modelActionError, setModelActionError] = useState(false)
  const [downloadError, setDownloadError] = useState(null)
  const inventoryRetryMs = useRef(1500)

  useEffect(() => {
    let cancelled = false
    let timer
    const refresh = () => setModelRevision(current => current + 1)
    requestModelInventory(modelRevision > 0)
      .then(inventory => {
        if (cancelled) return
        inventoryRetryMs.current = 1500
        setInventoryError(false)
        writeModelCache(inventory.models)
        const available = inventory.models.filter(model => model.available).map(model => model.id)
        const jobs = Object.fromEntries(inventory.models.map(model => [model.id, model.job]))
        const failed = inventory.models.find(model => model.job === 'failed' && model.error_status)
        setDownloadError(failed ? actionError('download', failed.error_status) : null)
        setModelProgress(Object.fromEntries(inventory.models.map(model => [model.id, model.progress])))
        setModelJobs(jobs)
        if (Object.values(jobs).some(job => job === 'downloading' || job === 'cancelling')) {
          timer = window.setTimeout(refresh, 1500)
        }
        setInstalledModels(available)
        const preferred = preferredInstalledModel(inventory, available)
        if (preferred) onModelsLoaded(available, preferred)
      })
      .catch(() => {
        if (!cancelled) {
          setInventoryError(true)
          timer = window.setTimeout(refresh, inventoryRetryMs.current)
          inventoryRetryMs.current = Math.min(30000, inventoryRetryMs.current * 2)
        }
      })
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [modelRevision, onModelsLoaded])

  const manageModel = async (model, action) => {
    setModelActionError(false)
    setDownloadError(null)
    setPendingModel(model.value)
    if (action === 'download') {
      setModelJobs(current => ({ ...current, [model.value]: 'checking' }))
    }
    try {
      await changeModel(model.value, action)
      setModelJobs(current => ({ ...current, [model.value]: action === 'download' ? 'downloading' : null }))
      setModelRevision(current => current + 1)
    } catch (error) {
      if (!error.status || error.status === 409) setModelRevision(current => current + 1)
      if (error.status === 409 && action === 'cancel') return
      if (action === 'download') {
        const job = error.status === 409 ? 'downloading' : null
        setModelJobs(current => ({ ...current, [model.value]: job }))
        if (job) return
      }
      setModelActionError(actionError(action, error.status))
    } finally {
      setPendingModel(null)
    }
  }

  return {
    installedModels, inventoryError, modelJobs, modelProgress, pendingModel,
    modelActionError: modelActionError || downloadError, manageModel
  }
}
