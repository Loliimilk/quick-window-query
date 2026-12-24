import { localLlmModels } from './modelCatalog.js'

const STORAGE_KEY = 'qwq.settings.v1'
const STORAGE_STATUS_EVENT = 'qwq-settings-storage-status'
let settingsStorageStatus = null
let unsavedSettings = null

function updateSettingsStorageStatus(status) {
  if (settingsStorageStatus === status) return
  settingsStorageStatus = status
  if (typeof window !== 'undefined') {
    queueMicrotask(() => {
      if (settingsStorageStatus === status) {
        window.dispatchEvent(new CustomEvent(STORAGE_STATUS_EVENT, { detail: status }))
      }
    })
  }
}

export function getSettingsStorageStatus() {
  return settingsStorageStatus
}

export function subscribeToSettingsStorageStatus(listener) {
  if (typeof window === 'undefined') return () => {}
  const handleStatus = event => listener(event.detail)
  window.addEventListener(STORAGE_STATUS_EVENT, handleStatus)
  return () => window.removeEventListener(STORAGE_STATUS_EVENT, handleStatus)
}

const defaults = {
  targetLanguage: 'ru',
  translationMode: 'llm',
  localLlmModel: 'qwen2.5',
  captureIntervalSeconds: 1
}

const ranges = {
  captureIntervalSeconds: [0, 10]
}

let captureSettingsSyncQueue = Promise.resolve()
let captureSettingsRevision = 0

const allowedValues = {
  translationMode: ['llm'],
  localLlmModel: localLlmModels.map(model => model.value)
}

export function preferredInstalledModel(inventory, available) {
  const local = available.filter(id => localLlmModels.some(model => model.value === id))
  return local.includes(inventory.default_model) ? inventory.default_model : local[0]
}

function clampNumber(value, fallback, range) {
  const number = Number(value)

  if (!Number.isFinite(number)) {
    return fallback
  }

  const [min, max] = range
  const clamped = Math.min(max, Math.max(min, number))

  return Math.round(clamped)
}

function normalizeChoice(value, fallback, options) {
  return options.includes(value) ? value : fallback
}

function readLegacyCaptureInterval(settings) {
  let interval
  if (settings.captureIntervalSeconds != null) {
    interval = Number(settings.captureIntervalSeconds)
  } else if (settings.captureIntervalMs != null) {
    interval = Number(settings.captureIntervalMs) / 1000
  } else {
    return defaults.captureIntervalSeconds
  }

  // Previous releases only allowed positive sub-second values. Keep those at
  // one second after migration; zero now has the distinct meaning “no wait”.
  return interval > 0 && interval < 0.5 ? 1 : interval
}

export function normalizeSettings(value) {
  const settings = value && typeof value === 'object' ? value : {}

  return {
    targetLanguage: typeof settings.targetLanguage === 'string' && /^[a-z]{2,3}$/.test(settings.targetLanguage ?? '') ? settings.targetLanguage : defaults.targetLanguage,
    translationMode: normalizeChoice(settings.translationMode, defaults.translationMode, allowedValues.translationMode),
    localLlmModel: normalizeChoice(settings.localLlmModel, defaults.localLlmModel, allowedValues.localLlmModel),
    captureIntervalSeconds: clampNumber(
      readLegacyCaptureInterval(settings),
      defaults.captureIntervalSeconds,
      ranges.captureIntervalSeconds
    )
  }
}

export function readSettings() {
  if (unsavedSettings) return unsavedSettings
  if (typeof window === 'undefined') {
    return defaults
  }

  try {
    const rawSettings = window.localStorage.getItem(STORAGE_KEY)
    if (rawSettings === null) {
      if (settingsStorageStatus !== 'recovered') updateSettingsStorageStatus(null)
      return defaults
    }
    const storedSettings = JSON.parse(rawSettings)
    if (!storedSettings || typeof storedSettings !== 'object' || Array.isArray(storedSettings)) {
      throw new Error('Stored settings have an invalid format')
    }
    if (settingsStorageStatus !== 'recovered') updateSettingsStorageStatus(null)
    return normalizeSettings(storedSettings)
  } catch {
    updateSettingsStorageStatus('read')
    return defaults
  }
}

export function writeSettings(settings, { automatic = false } = {}) {
  if (automatic && (settingsStorageStatus === 'read' || unsavedSettings)) return false
  if (typeof window === 'undefined') {
    return false
  }

  const next = normalizeSettings(settings)
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    unsavedSettings = null
    updateSettingsStorageStatus(
      settingsStorageStatus === 'read' || settingsStorageStatus === 'recovered'
        ? 'recovered'
        : null
    )
    return true
  } catch {
    unsavedSettings = next
    updateSettingsStorageStatus('write')
    return false
  }
}

export function resetSettings() {
  writeSettings(defaults)
  return defaults
}

export async function syncCaptureInterval(intervalSeconds) {
  const revision = ++captureSettingsRevision
  const request = captureSettingsSyncQueue.catch(() => {}).then(async () => {
    if (revision !== captureSettingsRevision) return null

    const response = await fetch('/api/capture/settings', {
      method: 'POST',
      signal: AbortSignal.timeout(6000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ interval_seconds: intervalSeconds })
    })

    if (!response.ok) {
      throw new Error(`Capture settings could not be applied (${response.status})`)
    }

    return response.json()
  })

  captureSettingsSyncQueue = request.catch(() => {})
  return request
}

export { defaults as defaultSettings, ranges as settingRanges }
