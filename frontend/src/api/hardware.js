import { getJson } from './http.js'

export function readSystemInfo() {
  return getJson('system-info', AbortSignal.timeout(8000))
}
