import { getJson, postJson, timeoutMs, withTimeout } from './http.js'

const modelsPath = 'llm/models'
let inventoryRequest = null

function readModels() {
  return getJson(modelsPath, withTimeout(timeoutMs.control))
}

export async function checkModelSpace(model) {
  // Always check current disk space, even if an earlier inventory request is pending.
  const data = await readModels()
  const free = data?.free_bytes
  const required = data?.required_bytes?.[model]
  if (!Number.isSafeInteger(free) || free < 0 || !Number.isSafeInteger(required) || required <= 0) {
    throw new Error('Invalid disk space data')
  }
  return { free, required, drive: data.storage_drive }
}

export async function changeModel(model, action) {
  await postJson(modelsPath, { model, action }, withTimeout(timeoutMs.modelAction))
}

export function requestModelInventory(force = false) {
  if (!force && inventoryRequest) return inventoryRequest
  const request = readModels()
    .then(inventory => {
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
