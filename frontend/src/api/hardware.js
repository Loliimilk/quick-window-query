import { getJson, timeoutMs, withTimeout } from './http.js'

export function readSystemInfo() {
  return getJson('system-info', withTimeout(timeoutMs.scan))
}
