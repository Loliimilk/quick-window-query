import { translateText } from '../../api/translation.js'

const cache = new Map()
const CACHE_LIMIT = 12
const TIMEOUT_MS = 600_000
let pending = null

const errors = {
  503: 'localLlmUnavailable',
  422: 'translationTooLong',
  502: 'translationInvalid'
}

export function cachedTranslation(key) {
  return cache.get(key)
}

export function cancelSuperseded(key) {
  if (!pending || pending.key === key) return
  pending.controller.abort()
  pending = null
}

async function translate(key, payload, signal) {
  const translation = await translateText(payload, signal)
  if (typeof translation !== 'string' || !translation.trim()) {
    return { key, error: 'translationInvalid' }
  }
  signal.throwIfAborted()
  const entry = { key, translation }
  cache.set(key, entry)
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value)
  return entry
}

// A tab change unmounts CapturePage but must not restart an identical translation.
export function requestTranslation(key, payload) {
  if (pending?.key === key) return pending.promise
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS)
  const promise = translate(key, payload, controller.signal)
    .catch(error => ({ key, error: errors[error.status] ?? 'translationFailed' }))
    .finally(() => {
      clearTimeout(timeout)
      if (pending?.controller === controller) pending = null
    })
  pending = { key, controller, promise }
  return promise
}
