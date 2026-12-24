import { useEffect, useState } from 'react'
import { readSettings, syncCaptureInterval } from './settingsStore.js'

export function useCaptureIntervalSync() {
  const [intervalSeconds, setIntervalSeconds] = useState(() => readSettings().captureIntervalSeconds)
  const [captureSyncState, setCaptureSyncState] = useState('syncing')

  useEffect(() => {
    let cancelled = false
    let retryTimer
    let retryDelayMs = 500

    const syncSavedCaptureInterval = async () => {
      try {
        await syncCaptureInterval(intervalSeconds)
        if (!cancelled) setCaptureSyncState('ready')
      } catch {
        if (cancelled) return
        setCaptureSyncState('error')
        retryTimer = window.setTimeout(syncSavedCaptureInterval, retryDelayMs)
        retryDelayMs = Math.min(retryDelayMs * 2, 10000)
      }
    }

    syncSavedCaptureInterval()
    return () => {
      cancelled = true
      window.clearTimeout(retryTimer)
    }
  }, [intervalSeconds])

  return { captureSyncState, onIntervalChange: setIntervalSeconds }
}
