import { useEffect, useRef, useState } from 'react'
import { preferredInstalledModel } from '../../../features/settings/settingsStore.js'
import { readModelCache, writeModelCache } from '../../../features/settings/hardwareCache.js'

let inventoryRequest = null

export function requestModelInventory(force = false) {
  if (!force && inventoryRequest) return inventoryRequest
  const request = fetch('/api/llm/models', { cache: 'no-store', signal: AbortSignal.timeout(6000) })
    .then(async response => {
      if (!response.ok) throw new Error('Local model service unavailable')
      const inventory = await response.json()
      if (!Array.isArray(inventory.models) || !inventory.models.every(model =>
        typeof model?.id === 'string' && typeof model.available === 'boolean'
      )) throw new Error('Invalid model inventory')
      return inventory
    })
    .finally(() => {
      if (inventoryRequest === request) inventoryRequest = null
    })
  inventoryRequest = request
  return request
}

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
    setPendingModel(model.value)
    if (action === 'download') {
      setModelJobs(current => ({ ...current, [model.value]: 'checking' }))
    }
    try {
      const response = await fetch('/api/llm/models', {
        method: 'POST',
        signal: AbortSignal.timeout(30000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: model.value, action })
      })
      if (!response.ok) {
        if (response.status === 409) {
          setModelRevision(current => current + 1)
          if (action === 'download') {
            setModelJobs(current => ({ ...current, [model.value]: 'downloading' }))
            return
          }
          if (action === 'cancel') return
        }
        if (action === 'download') {
          setModelJobs(current => ({ ...current, [model.value]: null }))
        }
        setModelActionError(actionError(action, response.status))
        return
      }
      setModelJobs(current => ({ ...current, [model.value]: action === 'download' ? 'downloading' : null }))
      setModelRevision(current => current + 1)
    } catch {
      if (action === 'download') {
        setModelJobs(current => ({ ...current, [model.value]: null }))
      }
      setModelActionError('error')
      setModelRevision(current => current + 1)
    } finally {
      setPendingModel(null)
    }
  }

  return { installedModels, inventoryError, modelJobs, modelProgress, pendingModel, modelActionError, manageModel }
}
