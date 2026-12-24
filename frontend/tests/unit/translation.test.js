import assert from 'node:assert/strict'
import test from 'node:test'
import { cachedTranslation, cancelSuperseded, requestTranslation } from '../../src/pages/capture/translationSession.js'

test('returning to capture reuses a pending translation and caches the result', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ translation: 'Привет' }))
  const payload = { text: 'Hello' }
  const pending = requestTranslation('first', payload)
  assert.equal(requestTranslation('first', payload), pending)
  assert.deepEqual(await pending, { key: 'first', translation: 'Привет' })
  assert.equal(cachedTranslation('first').translation, 'Привет')
  assert.equal(fetch.mock.callCount(), 1)
})

test('a late response after cancellation cannot populate the cache', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ translation: 'Late' }))
  const pending = requestTranslation('old', {})
  cancelSuperseded('new')
  assert.ok(fetch.mock.calls[0].arguments[1].signal.aborted)
  await pending
  assert.equal(cachedTranslation('old'), undefined)
})

test('a failed or empty translation can be retried', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }))
  assert.equal((await requestTranslation('retry', {})).error, 'localLlmUnavailable')
  fetch.mock.mockImplementation(async () => Response.json({ translation: ' ' }))
  assert.equal((await requestTranslation('retry', {})).error, 'translationInvalid')
  assert.equal(cachedTranslation('retry'), undefined)
  fetch.mock.mockImplementation(async () => Response.json({ translation: 'OK' }))
  assert.equal((await requestTranslation('retry', {})).translation, 'OK')
})
