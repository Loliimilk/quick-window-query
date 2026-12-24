import { getJson, postJson } from './http.js'

export function readOcrResult(signal) {
  return getJson('ocr-result', signal, { allowEmpty: true })
}

export function readCaptureState(signal) {
  return getJson('capture', signal)
}

export async function setCapture(active) {
  const response = await postJson('capture', { active })
  return response.json()
}

export async function updateCaptureInterval(intervalSeconds) {
  const response = await postJson('capture/settings', {
    interval_seconds: intervalSeconds
  }, AbortSignal.timeout(6000))
  return response.json()
}
