import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  preferredInstalledModel,
  readSettings,
  settingRanges,
  syncCaptureInterval,
  writeSettings
} from '../../features/settings/settingsStore.js'
import './settings.css'

const HARDWARE_CACHE_KEY = 'qwq.hardware-check.v6'
const MODEL_CACHE_KEY = 'qwq.model-inventory.v1'
const SYSTEM_MEMORY_RESERVE_GIB = 4
const MODEL_RUNTIME_MEMORY_GIB = 2.5
const GPU_RUNTIME_MEMORY_GIB = 0.75
const SCORE_WEIGHTS = { ram: 0.5, gpu: 0.35, cpu: 0.15, cpuOnlyRam: 0.7, cpuOnlyCpu: 0.3 }
const SUITABILITY_SCORE = { ideal: 80, borderline: 70 }
const CPU_REFERENCE_CLOCK_MHZ = 3500
const CPU_SMT_THREAD_WEIGHT = 0.5
let hardwareSnapshotRequest = null
let hardwareSnapshotForSession = null
let hardwareSnapshotError = null

function requestHardwareSnapshot(force = false) {
  if (hardwareSnapshotRequest) {
    const request = hardwareSnapshotRequest
    return request.finally(() => {
      if (hardwareSnapshotRequest === request) hardwareSnapshotRequest = null
    })
  }

  if (!force && hardwareSnapshotForSession) {
    return Promise.resolve(hardwareSnapshotForSession)
  }

  if (!hardwareSnapshotRequest) {
    hardwareSnapshotRequest = (async () => {
      try {
        const [response, inventory] = await Promise.all([
          fetch('/api/system-info', { cache: 'no-store' }),
          fetch('/api/llm/models', { cache: 'no-store', signal: AbortSignal.timeout(6000) })
            .then(result => result.ok ? result.json() : null)
            .catch(() => null),
        ])
        if (!response.ok) throw new Error('System info endpoint unavailable')
        const data = await response.json()
        data.accelerated_gpus = Array.isArray(inventory?.accelerated_gpus)
          ? inventory.accelerated_gpus : null
        if (!isHardwareSnapshot(data)) throw new Error('Invalid hardware data')
        const checkedAt = Date.now()
        hardwareSnapshotForSession = { data, checkedAt }
        hardwareSnapshotError = null
        writeHardwareCache(data, checkedAt)
        return hardwareSnapshotForSession
      } catch (error) {
        hardwareSnapshotError = error
        throw error
      }
    })()
  }

  const request = hardwareSnapshotRequest
  return request.finally(() => {
    if (hardwareSnapshotRequest === request) hardwareSnapshotRequest = null
  })
}

const targetLanguageOptions = [
  { value: 'ar', label: 'العربية' },
  { value: 'zh', label: '中文' },
  { value: 'en', label: 'English' },
  { value: 'fr', label: 'Français' },
  { value: 'de', label: 'Deutsch' },
  { value: 'hi', label: 'हिन्दी' },
  { value: 'id', label: 'Indonesia' },
  { value: 'it', label: 'Italiano' },
  { value: 'ja', label: '日本語' },
  { value: 'ko', label: '한국어' },
  { value: 'pl', label: 'Polski' },
  { value: 'pt', label: 'Português' },
  { value: 'ru', label: 'Русский' },
  { value: 'es', label: 'Español' },
  { value: 'tr', label: 'Türkçe' },
  { value: 'uk', label: 'Українська' },
  { value: 'vi', label: 'Tiếng Việt' }
]

const interfaceLanguages = targetLanguageOptions.filter(({ value }) => value === 'en' || value === 'ru')
const targetLanguages = [...targetLanguageOptions].sort((a, b) =>
  a.label.localeCompare(b.label, 'en', { sensitivity: 'base' })
)

// Q4_K_M file sizes; runtime estimate covers context and inference buffers.
const localLlmModels = [
  { value: 'qwen2.5', label: 'Qwen 2.5', tier: 'simple', size: '7B', minMemoryGiB: 4.68, cpuCapacity: 8, rank: 1 },
  { value: 'llama3.1', label: 'Llama 3.1', tier: 'medium', size: '8B', minMemoryGiB: 4.92, cpuCapacity: 10, rank: 2 },
  { value: 'gemma2', label: 'Gemma 2', tier: 'advanced', size: '9B', minMemoryGiB: 5.76, cpuCapacity: 12, rank: 3 }
]

function modelDisplayName(model, t) {
  return model.tier ? t(`pages.settings.hardware.modelTiers.${model.tier}`) : model.label
}


function isHardwareSnapshot(data) {
  const validDevices = devices => devices == null || (
    Array.isArray(devices) && devices.every(device => typeof device?.name === 'string')
  )
  return Number.isFinite(data?.total_ram_gib)
    && (data.cpu == null || typeof data.cpu === 'string')
    && (data.gpus == null || (Array.isArray(data.gpus) && data.gpus.every(name => typeof name === 'string')))
    && validDevices(data.accelerated_gpus)
    && validDevices(data.nvidia_gpus)
}

function readHardwareCache() {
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

function readModelCache() {
  if (typeof window === 'undefined') return null
  try {
    const models = JSON.parse(window.localStorage.getItem(MODEL_CACHE_KEY))?.models
    return Array.isArray(models) && models.every(model => typeof model.id === 'string' && typeof model.available === 'boolean')
      ? models : null
  } catch {
    return null
  }
}

function writeModelCache(models) {
  try {
    window.localStorage.setItem(MODEL_CACHE_KEY, JSON.stringify({ models: models.map(({ id, available }) => ({ id, available: Boolean(available) })) }))
  } catch {
    // The current inventory remains available for this visit.
  }
}

function writeHardwareCache(data, checkedAt) {
  try {
    window.localStorage.setItem(HARDWARE_CACHE_KEY, JSON.stringify({ data, checkedAt }))
  } catch {
    return
  }
}

function getModelFits(hardware) {
  const ram = Number(hardware?.total_ram_gib)
  if (!Number.isFinite(ram) || ram <= 0) return []
  const threads = Number(hardware.cpu_threads)
  const cores = Number(hardware.cpu_cores)
  const maxClockMHz = Number(hardware.cpu_max_clock_mhz)
  const acceleratedGPUs = hardware.accelerated_gpus ?? []
  const gpuMemory = Math.max(0, ...acceleratedGPUs
    .map(gpu => Number(gpu?.free_vram_gib ?? gpu?.total_vram_gib))
    .filter(Number.isFinite))
  const availableRam = Math.max(0, ram - SYSTEM_MEMORY_RESERVE_GIB)
  const cpuKnown = Number.isFinite(threads) && threads > 0
  const physicalCores = Number.isFinite(cores) && cores > 0
    ? Math.min(threads, cores) : threads
  // Count physical cores fully and SMT siblings partially; use the reported
  // maximum clock to distinguish CPUs that have the same logical thread count.
  const effectiveCpuCapacity = cpuKnown
    ? (physicalCores + Math.max(0, threads - physicalCores) * CPU_SMT_THREAD_WEIGHT)
      * (Number.isFinite(maxClockMHz) && maxClockMHz > 0 ? maxClockMHz / CPU_REFERENCE_CLOCK_MHZ : 1)
    : 0

  return localLlmModels.map(model => {
    const workingMemory = model.minMemoryGiB + MODEL_RUNTIME_MEMORY_GIB
    const cpuMemoryMargin = availableRam - workingMemory
    const cpuSpeedRatio = cpuKnown ? effectiveCpuCapacity / model.cpuCapacity : 0
    const cpuRamHeadroom = Math.max(0, cpuMemoryMargin) / ram
    const ramScore = Math.min(1, cpuRamHeadroom / 0.4)
    const cpuScore = Math.min(1, cpuSpeedRatio)
    const cpuOnlyScore = (ramScore * SCORE_WEIGHTS.cpuOnlyRam + cpuScore * SCORE_WEIGHTS.cpuOnlyCpu) * 100

    // Keep an OS/app reserve in system RAM. Any model memory beyond VRAM is
    // treated as CPU-offloaded memory, which can run but is usually slower.
    const gpuMemoryNeed = workingMemory + GPU_RUNTIME_MEMORY_GIB
    const gpuOffload = gpuMemory > 0 ? Math.min(1, gpuMemory / gpuMemoryNeed) : 0
    const hybridMemoryNeed = workingMemory - Math.min(gpuMemory, gpuMemoryNeed)
    const gpuMemoryMargin = availableRam - Math.max(1.5, hybridMemoryNeed)
    const gpuRamHeadroom = Math.max(0, gpuMemoryMargin) / ram
    const gpuRamScore = Math.min(1, gpuRamHeadroom / 0.25)
    const gpuScore = gpuMemory > 0 && gpuMemoryMargin >= 0
      ? (gpuRamScore * SCORE_WEIGHTS.ram + gpuOffload * SCORE_WEIGHTS.gpu + cpuScore * SCORE_WEIGHTS.cpu) * 100
      : 0
    const score = Math.max(cpuMemoryMargin >= 0 ? cpuOnlyScore : 0, gpuScore)
    const fit = score >= SUITABILITY_SCORE.ideal ? 'ideal'
      : score >= SUITABILITY_SCORE.borderline ? 'borderline' : 'insufficient'
    const coverage = score / SUITABILITY_SCORE.ideal

    return {
      ...model,
      fit,
      coverage,
      cpu: !cpuKnown ? 'unknown' : cpuSpeedRatio >= 1 ? 'enough' : cpuSpeedRatio >= 0.6 ? 'tight' : 'low',
      gpu: gpuMemory >= gpuMemoryNeed + 1 ? 'enough'
        : gpuOffload >= 0.7 ? 'tight'
        : gpuMemory > 0 ? 'low'
        : acceleratedGPUs.length > 0 ? 'shared'
        : hardware.accelerated_gpus == null ? 'unverified' : 'noAcceleration',
      ram: availableRam >= workingMemory + 2 ? 'enough'
        : availableRam >= workingMemory ? 'tight' : 'low',
    }
  })
}

function SettingsPreference({ label, children, className = '' }) {
  return (
    <div className={`settings-preference-row ${className}`.trim()}>
      <span className="settings-preference-label">{label}</span>
      <div className="settings-preference-control">{children}</div>
    </div>
  )
}

function LanguageSelect({ label, value, options, onChange }) {
  return (
    <div className="settings-language-select">
      <select
        className="settings-language-input"
        aria-label={label}
        value={value}
        onChange={event => onChange(event.target.value)}
      >
        {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </div>
  )
}

function CaptureIntervalControl({ label, value, onChange, syncState, t }) {
  const [min, max] = settingRanges.captureIntervalSeconds
  const displayValue = value === 0
    ? t('pages.settings.captureMaxSpeed')
    : t('pages.settings.captureSeconds', { count: value })

  return (
    <div className="settings-capture-control">
      <div className="settings-capture-track">
        <input
          type="range"
          min={min}
          max={max}
          step="1"
          value={value}
          aria-label={label}
          aria-valuetext={displayValue}
          style={{ '--range-fill': `${(value - min) / (max - min) * 100}%` }}
          onChange={event => onChange(Number(event.target.value))}
        />
        <output className="settings-capture-value">{displayValue}</output>
      </div>

      {value === 0 && <p className="settings-help">{t('pages.settings.captureMaxSpeedHint')}</p>}
      {syncState === 'error' && (
        <p className="settings-inline-error" role="status">{t('pages.settings.captureSyncError')}</p>
      )}
    </div>
  )
}

function modelFitText(model, t) {
  return t(`pages.settings.hardware.fit.${model.fit}`)
}

function modelFitDetails(model, t) {
  return ['cpu', 'gpu', 'ram'].map(part =>
    t(`pages.settings.hardware.fitReason.${part}.${model[part]}`)
  ).join(' · ')
}

function ModelSuitability({ models, t }) {
  const [openModel, setOpenModel] = useState(null)
  const trackRef = useRef(null)
  const positions = new Map()
  const zones = [
    { fit: 'insufficient', left: 3, right: 30, low: 0.5, high: 1 },
    { fit: 'borderline', left: 36, right: 64, low: 1, high: 1.2 },
    { fit: 'ideal', left: 70, right: 97, low: 1, high: 2 },
  ]
  for (const { fit, left, right, low, high } of zones) {
    const peers = models.filter(model => model.fit === fit)
      .sort((a, b) => a.coverage - b.coverage || b.rank - a.rank)
    let previous = left - 7
    for (const [index, model] of peers.entries()) {
      const progress = Math.max(0, Math.min(1, (model.coverage - low) / (high - low)))
      const roomForPeers = 7 * (peers.length - index - 1)
      const position = Math.min(right - roomForPeers, Math.max(previous + 7, left + progress * (right - left)))
      positions.set(model.value, position)
      previous = position
    }
  }

  useEffect(() => {
    if (openModel === null) return

    const dismissOutside = event => {
      if (!trackRef.current?.contains(event.target) || !event.target.closest('.settings-suitability-marker')) {
        setOpenModel(null)
      }
    }

    document.addEventListener('pointerdown', dismissOutside)
    return () => document.removeEventListener('pointerdown', dismissOutside)
  }, [openModel])

  return (
    <section className="settings-suitability" aria-label={t('pages.settings.hardware.suitability')}>
      <strong>{t('pages.settings.hardware.suitability')}</strong>
      <div className="settings-suitability-track" ref={trackRef}>
        {models.map(model => (
          <button key={model.value} type="button" className={`settings-suitability-marker is-${model.fit}`}
            aria-expanded={openModel === model.value}
            aria-label={`${modelDisplayName(model, t)} · ${modelFitText(model, t)}. ${modelFitDetails(model, t)}`}
            onClick={() => setOpenModel(current => current === model.value ? null : model.value)}
            onKeyDown={event => { if (event.key === 'Escape') setOpenModel(null) }}
            style={{ '--fit-position': `${positions.get(model.value)}cqw` }}>
            <span className="settings-suitability-tooltip" aria-hidden="true">
              <span className="settings-suitability-tooltip-heading">
                <strong>{modelDisplayName(model, t)}</strong>
                <span className={`settings-fit-badge is-${model.fit}`}>{modelFitText(model, t)}</span>
              </span>
              <span className="settings-suitability-reasons">
                {['cpu', 'gpu', 'ram'].map(part => (
                  <span key={part}>{t(`pages.settings.hardware.fitReason.${part}.${model[part]}`)}</span>
                ))}
              </span>
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}

function HardwareSummary({ hardware, scanState, scanMessage, onScan, locale, t }) {
  const suitability = getModelFits(hardware)
  const detectedGPUs = hardware?.accelerated_gpus?.length
    ? hardware.accelerated_gpus : (hardware?.nvidia_gpus ?? [])
  const graphicsCards = Array.isArray(hardware?.gpus) ? hardware.gpus : []
  const gpu = [...detectedGPUs].sort((a, b) => Number(b.total_vram_gib) - Number(a.total_vram_gib))[0]
  const gpuName = gpu?.name ?? graphicsCards[0]
  const cpuSummary = hardware?.cpu
    ? [
        hardware.cpu,
        hardware.cpu_cores ? `${hardware.cpu_cores} ${t('pages.settings.hardware.cores')}` : null,
        hardware.cpu_threads ? `${hardware.cpu_threads} ${t('pages.settings.hardware.threads')}` : null,
        hardware.cpu_max_clock_mhz ? t('pages.settings.hardware.cpuMaxClock', {
          value: (hardware.cpu_max_clock_mhz / 1000).toLocaleString(locale, { maximumFractionDigits: 1 })
        }) : null
      ].filter(Boolean).join(' · ')
    : t('pages.settings.hardware.unknown')

  return (
    <>
    <details className="settings-hardware">
      <summary>
        <span>{t('pages.settings.hardware.title')}</span>
        <span
          className={`settings-hardware-preview ${scanState === 'error' ? 'is-error' : ''}`}
          role={scanState === 'error' || scanState === 'scanning' ? 'status' : undefined}
        >
          {scanState === 'error'
            ? t('pages.settings.hardware.summaryError')
            : scanState === 'scanning'
              ? t('pages.settings.hardware.summaryScanning')
              : hardware
                ? `${hardware.total_ram_gib} ${t('pages.settings.gib')} ${t('pages.settings.hardware.ramShort')}`
                : ''}
        </span>
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="m6 8 4 4 4-4" /></svg>
      </summary>
      <div className="settings-hardware-details">
        {scanState === 'error' && (
          <div className={`settings-hardware-state ${hardware ? 'is-warning' : 'is-error'}`} role="status">
            {t(`pages.settings.hardware.${hardware ? 'staleData' : 'error'}`)}
          </div>
        )}
        {scanState === 'scanning' ? (
          <div className="settings-hardware-progress" role="status">
            <span className="settings-scan-spinner" aria-hidden="true" />
            {t('pages.settings.hardware.checkingComponents')}
          </div>
        ) : hardware ? (
          <>
          <dl className="settings-hardware-facts">
            <div>
              <dt>{t('pages.settings.hardware.ram')}</dt>
              <dd>
                {hardware.total_ram_gib} {t('pages.settings.gib')}
              </dd>
            </div>
            <div>
              <dt>{t('pages.settings.hardware.gpu')}</dt>
              <dd>{gpuName || t('pages.settings.hardware.unknown')}</dd>
            </div>
            <div>
              <dt>{t('pages.settings.hardware.cpu')}</dt>
              <dd>{cpuSummary}</dd>
            </div>
            {gpu?.total_vram_gib > 0 && (
              <div>
                <dt>{t('pages.settings.hardware.totalVram')}</dt>
                <dd>{gpu.total_vram_gib} {t('pages.settings.gib')}</dd>
              </div>
            )}
          </dl>
          {suitability.length > 0 && <ModelSuitability models={suitability} t={t} />}
          </>
        ) : scanState !== 'error' && scanState !== 'scanning' ? (
          <div className="settings-hardware-state">{t('pages.settings.hardware.notChecked')}</div>
        ) : null}
        {scanMessage && scanState !== 'error' && <p className="settings-scan-message" role="status">{scanMessage}</p>}
        {scanState !== 'error' && (
          <button
            type="button"
            className="settings-action-button settings-hardware-refresh"
            disabled={scanState === 'scanning'}
            onClick={onScan}
          >
            {t(`pages.settings.hardware.${scanState === 'scanning' ? 'scanning' : 'chooseButton'}`)}
          </button>
        )}
      </div>
    </details>
    {scanState === 'error' && (
      <button type="button" className="settings-action-button settings-hardware-retry" onClick={onScan}>
        {t('pages.settings.hardware.retry')}
      </button>
    )}
    </>
  )
}

function LocalModelPicker({ value, installedModels, inventoryError, modelJobs, modelProgress, pendingModel, onModelAction, hardware, scanState, onChange, onScan, scanMessage, locale, t }) {
  const modelButtonRefs = useRef({})
  const fits = getModelFits(hardware)
  const models = localLlmModels
  const isAvailable = model => installedModels?.includes(model.value) ?? false
  const selectableModels = models.filter(isAvailable)
  const tabStopModel = selectableModels.find(model => model.value === value) ?? selectableModels[0]

  const handleModelKeyDown = event => {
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
          const inventoryKnown = installedModels !== null
          const installed = inventoryKnown && available
          const missing = inventoryKnown && !available
          const progress = modelProgress[model.value]
          const availability = !inventoryKnown ? t('pages.settings.modelFiles.checking')
            : modelJobs[model.value] === 'checking' ? t('pages.settings.modelFiles.checking')
            : modelJobs[model.value] === 'downloading' ? t('pages.settings.modelFiles.downloading')
            : modelJobs[model.value] === 'cancelling' ? t('pages.settings.modelFiles.cancelling')
            : installed && modelFit ? modelFitText(modelFit, t)
            : missing ? t('pages.settings.hardware.notInstalled')
            : t('pages.settings.hardware.fit.unchecked')
          return (
            <div className="settings-model-row" key={model.value}>
              <button
                type="button"
                className={`settings-model-card ${value === model.value ? 'is-selected' : ''} ${installed ? 'is-installed' : ''} ${missing ? 'is-missing' : ''} ${!inventoryKnown ? 'is-loading' : ''}`}
                role="radio"
                aria-checked={value === model.value}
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
              ) : modelJobs[model.value] === 'downloading' ? (
                <button type="button" className="settings-model-action is-download is-progress" disabled={pendingModel === model.value} onClick={() => onModelAction(model, 'cancel')}
                  aria-label={t('pages.settings.modelFiles.cancelDownload')}
                  style={{ '--download-progress': (progress ?? 0) / 100 }}>
                  <span>{t('pages.settings.modelFiles.cancelProgress', { progress: progress == null ? '' : ` · ${Math.floor(progress)}%` })}</span>
                </button>
              ) : modelJobs[model.value] === 'cancelling' ? (
                <button type="button" className="settings-model-action is-delete" disabled>{t('pages.settings.modelFiles.cancelling')}</button>
              ) : (installed || missing) && (
                <button type="button" className={installed ? 'settings-model-action is-delete' : 'settings-model-action is-download'}
                  disabled={scanState === 'scanning' || pendingModel === model.value}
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
        onScan={onScan}
        locale={locale}
        t={t}
      />
    </div>
  )
}

function ModelActionConfirmDialog({ model, action, onClose, onConfirm, t }) {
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
    ? (spaceCheck.free / 1024 ** 3).toLocaleString(undefined, { maximumFractionDigits: 1 })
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
      {isDownload && missingBytes > 0 && <p role="alert">{t('pages.settings.modelFiles.freeSpace', { amount: (Math.ceil(missingBytes / 1024 ** 3 * 10) / 10).toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 }) })}</p>}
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

function Settings() {
  const { t, i18n } = useTranslation()
  const [settings, setSettings] = useState(() => readSettings())
  const [cachedModels] = useState(readModelCache)
  const [installedModels, setInstalledModels] = useState(() => cachedModels?.filter(model => model.available).map(model => model.id) ?? null)
  const [inventoryError, setInventoryError] = useState(false)
  const [modelJobs, setModelJobs] = useState({})
  const [modelProgress, setModelProgress] = useState({})
  const [modelRevision, setModelRevision] = useState(0)
  const [pendingModel, setPendingModel] = useState(null)
  const [modelActionError, setModelActionError] = useState(false)
  const [modelActionConfirmation, setModelActionConfirmation] = useState(null)
  const [cachedHardware] = useState(readHardwareCache)
  const [hardware, setHardware] = useState(() => cachedHardware?.data ?? null)
  const [scanState, setScanState] = useState(() => cachedHardware?.data ? 'ready' : 'scanning')
  const [scanResult, setScanResult] = useState(null)
  const scanMessage = scanResult
    ? t(`pages.settings.hardware.${scanResult.key}`, scanResult.model
      ? { model: modelDisplayName(scanResult.model, t) } : {})
    : ''
  const inventoryRetryMs = useRef(1500)
  const [captureSyncState, setCaptureSyncState] = useState('ready')
  const captureSyncRevision = useRef(0)
  const currentLanguage = i18n.language

  useEffect(() => {
    let cancelled = false
    let timer
    const refresh = () => setModelRevision(current => current + 1)
    fetch('/api/llm/models', { cache: 'no-store', signal: AbortSignal.timeout(6000) })
      .then(response => {
        if (!response.ok) throw new Error('Local model service unavailable')
        return response.json()
      })
      .then(inventory => {
        if (cancelled) return
        if (!Array.isArray(inventory.models)) throw new Error('Invalid model inventory')
        inventoryRetryMs.current = 1500
        setInventoryError(false)
        writeModelCache(inventory.models)
        const available = inventory.models.filter(model => model.available).map(model => model.id)
        const jobs = Object.fromEntries((inventory.models ?? []).map(model => [model.id, model.job]))
        setModelProgress(Object.fromEntries((inventory.models ?? []).map(model => [model.id, model.progress])))
        setModelJobs(jobs)
        if (Object.values(jobs).some(job => job === 'downloading' || job === 'cancelling')) {
          timer = window.setTimeout(refresh, 1500)
        }
        setInstalledModels(available)
        const preferred = preferredInstalledModel(inventory, available)
        if (!preferred) return
        setSettings(current => {
          if (available.includes(current.localLlmModel)) return current
          const next = { ...current, localLlmModel: preferred }
          writeSettings(next)
          return next
        })
      })
      .catch(() => {
        if (!cancelled) {
          setInventoryError(true)
          timer = window.setTimeout(refresh, inventoryRetryMs.current)
          inventoryRetryMs.current = Math.min(30000, inventoryRetryMs.current * 2)
        }
      })
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [modelRevision])

  const manageModel = async (model, action) => {
    setModelActionError(false)
    setPendingModel(model.value)
    if (action === 'download') {
      setModelJobs(current => ({ ...current, [model.value]: 'checking' }))
    }
    try {
      const response = await fetch('/api/llm/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: model.value, action })
      })
      if (!response.ok) {
        if (action === 'download') {
          setModelJobs(current => ({ ...current, [model.value]: null }))
        }
        setModelActionError(
          response.status === 507 ? 'noSpace'
            : response.status === 503 ? 'connection'
              : action === 'download' && response.status === 502 ? 'sourceInvalid'
                : action === 'download' && response.status === 409 ? 'alreadyRunning'
                  : action === 'delete' && response.status === 409 ? 'deleteFailed'
                    : 'error'
        )
        return
      }
      setModelJobs(current => ({ ...current, [model.value]: action === 'download' ? 'downloading' : null }))
      setModelRevision(current => current + 1)
    } catch {
      if (action === 'download') {
        setModelJobs(current => ({ ...current, [model.value]: null }))
      }
      setModelActionError('error')
    } finally {
      setPendingModel(null)
    }
  }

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
    setSettings(currentSettings => {
      const nextSettings = { ...currentSettings, ...patch }
      writeSettings(nextSettings)
      return nextSettings
    })

    if (patch.captureIntervalSeconds != null) {
      applyCaptureInterval(patch.captureIntervalSeconds)
    }
  }, [applyCaptureInterval])

  const scanHardware = useCallback(async () => {
    setScanState('scanning')
    setScanResult(null)

    try {
      const { data } = await requestHardwareSnapshot(true)
      setHardware(data)
      const candidates = getModelFits(data).filter(model =>
        installedModels?.includes(model.value) && model.fit !== 'insufficient'
      )
      const bestModel = candidates.find(model => model.fit === 'ideal') ?? candidates[0]
      if (bestModel) {
        setScanResult({ key: 'applied', model: bestModel })
      } else {
        const hasLocalModel = localLlmModels.some(model => installedModels?.includes(model.value))
        setScanResult({ key: installedModels === null
          ? 'inventoryUnavailable' : hasLocalModel ? 'noModelFitsHint' : 'noModelInstalled' })
      }
      setScanState('ready')
    } catch {
      setScanState('error')
    }
  }, [installedModels])

  useEffect(() => {
    if (cachedHardware?.data) return
    let cancelled = false
    const loadHardware = async () => {
      try {
        const { data } = await requestHardwareSnapshot()
        if (cancelled) return
        setHardware(data)
        setScanState(hardwareSnapshotError ? 'error' : 'ready')
      } catch {
        if (!cancelled) setScanState('error')
      }
    }

    loadHardware()
    return () => { cancelled = true }
  }, [cachedHardware])

  return (
    <div className="pages settings-page">
      <div className="settings-layout">
        <header className="settings-hero">
          <h1>{t('pages.settings.title')}</h1>
        </header>

        <div className="settings-workspace">
          <section className="settings-group settings-preferences" aria-labelledby="settings-general-title">
            <h2 className="settings-group-heading" id="settings-general-title">{t('pages.settings.generalSection')}</h2>
            <SettingsPreference label={t('pages.settings.interfaceLanguage')}>
              <LanguageSelect
                label={t('pages.settings.interfaceLanguage')}
                value={currentLanguage}
                options={interfaceLanguages}
                onChange={language => i18n.changeLanguage(language)}
              />
            </SettingsPreference>
            <SettingsPreference label={t('pages.settings.targetLanguage')}>
              <LanguageSelect
                label={t('pages.settings.targetLanguage')}
                value={settings.targetLanguage}
                options={targetLanguages}
                onChange={targetLanguage => commitSettings({ targetLanguage })}
              />
            </SettingsPreference>
            <SettingsPreference label={t('pages.settings.captureInterval')} className="is-interval">
              <CaptureIntervalControl
                label={t('pages.settings.captureInterval')}
                value={settings.captureIntervalSeconds}
                syncState={captureSyncState}
                onChange={captureIntervalSeconds => commitSettings({ captureIntervalSeconds })}
                t={t}
              />
            </SettingsPreference>
          </section>
          <section className="settings-group settings-processing" aria-label={t('pages.settings.localModel')}>
            <LocalModelPicker
              value={settings.localLlmModel}
              installedModels={installedModels}
              inventoryError={inventoryError}
              modelJobs={modelJobs}
              modelProgress={modelProgress}
              pendingModel={pendingModel}
                onModelAction={(model, action) => {
                  if (action === 'cancel') manageModel(model, action)
                  else setModelActionConfirmation({ model, action })
                }}
              hardware={hardware}
              scanState={scanState}
              onChange={localLlmModel => commitSettings({ localLlmModel })}
              onScan={scanHardware}
              scanMessage={scanMessage}
              locale={currentLanguage}
              t={t}
            />
            {(modelActionError || Object.values(modelJobs).includes('failed')) && (
              <p className="settings-inline-error" role="status">{t(`pages.settings.modelFiles.${modelActionError || 'downloadFailed'}`)}</p>
            )}
          </section>
        </div>
      </div>
      {modelActionConfirmation && (
        <ModelActionConfirmDialog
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

export default Settings
