async function request(path, options) {
  const response = await fetch('/api/' + path, options)
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status} for ${path}`)
    error.status = response.status
    error.method = options.method ?? 'GET'
    throw error
  }
  return response
}

export async function getJson(path, signal, { allowEmpty = false } = {}) {
  const response = await request(path, { cache: 'no-store', signal })
  if (allowEmpty && response.status === 204) return null
  return response.json()
}

export function postJson(path, body, signal) {
  return request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal
  })
}
