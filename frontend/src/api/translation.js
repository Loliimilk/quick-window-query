import { postJson } from './http.js'

export async function translateText(payload, signal) {
  const response = await postJson('translate', payload, signal)
  const { translation } = await response.json()
  return translation
}
