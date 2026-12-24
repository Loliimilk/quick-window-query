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
