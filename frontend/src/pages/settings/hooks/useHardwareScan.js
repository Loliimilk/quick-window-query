import { useEffect, useMemo, useState } from 'react'
import { isHardwareSnapshot, readHardwareCache, writeHardwareCache } from '../../../features/settings/hardwareCache.js'
import { getModelFits } from '../../../features/settings/modelSuitability.js'
import { requestModelInventory } from '../../../features/settings/modelInventory.js'

let hardwareSnapshotRequest = null
let hardwareSnapshotForSession = null

async function fetchHardwareSnapshot() {
  const [response, inventory] = await Promise.all([
    fetch('/api/system-info', { cache: 'no-store', signal: AbortSignal.timeout(8000) }),
    requestModelInventory().catch(() => null),
  ])
  if (!response.ok) throw new Error('System info endpoint unavailable')
  const data = await response.json()
  data.accelerated_gpus = Array.isArray(inventory?.accelerated_gpus) ? inventory.accelerated_gpus : null
  if (!isHardwareSnapshot(data)) throw new Error('Invalid hardware data')
  hardwareSnapshotForSession = data
  writeHardwareCache(data, Date.now())
  return data
}

function requestHardwareSnapshot(force = false) {
  if (hardwareSnapshotRequest) return hardwareSnapshotRequest
  if (!force && hardwareSnapshotForSession) return Promise.resolve(hardwareSnapshotForSession)
  hardwareSnapshotRequest = fetchHardwareSnapshot().finally(() => { hardwareSnapshotRequest = null })
  return hardwareSnapshotRequest
}

function recommendModel(fits, installedModels) {
  if (installedModels === null) return { key: 'inventoryUnavailable' }
  const installed = fits.filter(model => installedModels.includes(model.value))
  const model = installed.find(item => item.fit === 'ideal') ?? installed.find(item => item.fit === 'borderline')
  if (model) return { key: 'applied', model }
  return { key: installed.length ? 'noModelFitsHint' : 'noModelInstalled' }
}

export default function useHardwareScan(installedModels) {
  const [cachedHardware] = useState(readHardwareCache)
  const [hardware, setHardware] = useState(() => cachedHardware?.data ?? null)
  const [scanState, setScanState] = useState(() => cachedHardware?.data ? 'ready' : 'scanning')
  const [showRecommendation, setShowRecommendation] = useState(false)
  const fits = useMemo(() => getModelFits(hardware), [hardware])
  const scanResult = showRecommendation ? recommendModel(fits, installedModels) : null

  async function scanHardware() {
    setScanState('scanning')
    setShowRecommendation(false)
    try {
      setHardware(await requestHardwareSnapshot(true))
      setShowRecommendation(true)
      setScanState('ready')
    } catch {
      setScanState('error')
    }
  }

  useEffect(() => {
    if (cachedHardware?.data) return
    let cancelled = false
    const loadHardware = async () => {
      try {
        const data = await requestHardwareSnapshot()
        if (cancelled) return
        setHardware(data)
        setScanState('ready')
      } catch {
        if (!cancelled) setScanState('error')
      }
    }

    loadHardware()
    return () => { cancelled = true }
  }, [cachedHardware])

  return { hardware, fits, scanState, scanHardware, scanResult }
}
