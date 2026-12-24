import { getJson, postJson, timeoutMs, withTimeout } from './http.js'

export function readOcrResult(signal) {
  return getJson('ocr-result', withTimeout(timeoutMs.control, signal), { allowEmpty: true })
}

export function readCaptureState(signal) {
  return getJson('capture', withTimeout(timeoutMs.control, signal))
}

export async function setCapture(active) {
  const response = await postJson('capture', { active }, withTimeout(timeoutMs.control))
  return response.json()
}

export async function updateCaptureInterval(intervalSeconds) {
  const response = await postJson('capture/settings', {
    interval_seconds: intervalSeconds
  }, withTimeout(timeoutMs.control))
  return response.json()
}
