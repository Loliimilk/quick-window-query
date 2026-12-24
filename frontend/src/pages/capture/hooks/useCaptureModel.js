import { useEffect, useState } from 'react'
import { readModelCache } from '../../../features/settings/hardwareCache.js'
import { preferredInstalledModel, readSettings, writeSettings } from '../../../features/settings/settingsStore.js'
import { requestModelInventory } from '../../../features/settings/modelInventory.js'

function availableIds(models) {
  return models.filter(item => item.available).map(item => item.id)
}

export default function useCaptureModel() {
  const [settings, setSettings] = useState(readSettings)
  const [installed, setInstalled] = useState(() => availableIds(readModelCache() ?? []))

  function selectModel(localLlmModel, automatic = false) {
    const next = { ...readSettings(), localLlmModel }
    writeSettings(next, { automatic })
    setSettings(next)
  }

  useEffect(() => {
    let cancelled = false
    requestModelInventory().then(inventory => {
      if (cancelled) return
      const available = availableIds(inventory.models)
      setInstalled(available)
      const preferred = preferredInstalledModel(inventory, available)
      if (preferred && !available.includes(readSettings().localLlmModel)) {
        selectModel(preferred, true)
      }
    }).catch(() => { /* Keep the cached inventory while offline. */ })
    return () => { cancelled = true }
  }, [])

  return { model: settings.localLlmModel, targetLanguage: settings.targetLanguage, installed, selectModel }
}
