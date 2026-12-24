import { postJson, timeoutMs, withTimeout } from './http.js'

const MAX_TEXT_CHARACTERS = 8000

export function translationErrorKey(error) {
  if (error.name === 'TimeoutError' || error.status === 504) return 'translationTimeout'
  if (error.status === 413 || error.status === 422) return 'translationTooLong'
  if (error.status === 503) return 'localLlmUnavailable'
  if (error.status === 502 || error instanceof SyntaxError) return 'translationInvalid'
  return 'translationFailed'
}

export async function translateText(payload, signal) {
  const text = payload.text?.trim()
  // String.length counts UTF-16 units. The API counts Unicode code points.
  if (text?.length > MAX_TEXT_CHARACTERS && Array.from(text).length > MAX_TEXT_CHARACTERS) {
    throw Object.assign(new Error('Text too long'), { status: 413 })
  }
  const deadline = withTimeout(timeoutMs.translation, signal)
  try {
    const response = await postJson('translate', { ...payload, text }, deadline)
    return await response.json()
  } catch (error) {
    deadline.throwIfAborted()
    throw error
  }
}
