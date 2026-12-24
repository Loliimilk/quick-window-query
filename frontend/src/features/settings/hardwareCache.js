const HARDWARE_CACHE_KEY = 'qwq.hardware-check.v7'
const MODEL_CACHE_KEY = 'qwq.model-inventory.v1'

export function isHardwareSnapshot(data) {
  const validDevices = devices => devices == null || (
    Array.isArray(devices) && devices.every(device => typeof device?.name === 'string')
  )
  return Number.isFinite(data?.total_ram_gib)
    && (data.cpu == null || typeof data.cpu === 'string')
    && (data.gpus == null || (Array.isArray(data.gpus) && data.gpus.every(name => typeof name === 'string')))
    && validDevices(data.accelerated_gpus)
    && validDevices(data.nvidia_gpus)
}

export function readHardwareCache() {
  if (typeof window === 'undefined') return null

  try {
    const raw = window.localStorage.getItem(HARDWARE_CACHE_KEY)
    if (!raw) return null
    const cache = JSON.parse(raw)
    if (!isHardwareSnapshot(cache?.data) || !Number.isFinite(cache.checkedAt)) return null
    return cache
  } catch {
    return null
  }
}

export function readModelCache() {
  if (typeof window === 'undefined') return null
  try {
    const models = JSON.parse(window.localStorage.getItem(MODEL_CACHE_KEY))?.models
    return Array.isArray(models) && models.every(model => typeof model.id === 'string' && typeof model.available === 'boolean')
      ? models : null
  } catch {
    return null
  }
}

export function writeModelCache(models) {
  try {
    window.localStorage.setItem(MODEL_CACHE_KEY, JSON.stringify({ models: models.map(({ id, available }) => ({ id, available: Boolean(available) })) }))
  } catch {
    // The current inventory remains available for this visit.
  }
}

export function writeHardwareCache(data, checkedAt) {
  try {
    window.localStorage.setItem(HARDWARE_CACHE_KEY, JSON.stringify({ data, checkedAt }))
  } catch {
    return
  }
}
