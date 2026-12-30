import { targetLanguageOptions } from '../../features/settings/languageOptions.js'

const codes = new Set(targetLanguageOptions.map(option => option.value))
const key = 'qwq.quickPair.v1'

export function readQuickPair(home) {
  try {
    const pair = JSON.parse(localStorage.getItem(key))
    if (pair?.home === home && codes.has(pair.target) && pair.source !== pair.target &&
        codes.has(pair.source)) {
      return { source: pair.source, target: pair.target }
    }
  } catch {
    // Invalid or unavailable storage must not block translation.
  }
  return { source: home === 'en' ? 'ru' : 'en', target: home }
}

export function rememberQuickPair({ home, source, target }) {
  if (!target) return
  try {
    localStorage.setItem(key, JSON.stringify({ home, source, target }))
  } catch {
    // The in-memory draft still retains the selection.
  }
}
