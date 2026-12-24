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
  for (const result of [null, [], { translation: ' ' }, { translation: 1 }]) {
    fetch.mock.mockImplementation(async () => Response.json(result))
    assert.equal((await requestTranslation('retry', {})).error, 'translationInvalid')
  }
  assert.equal(cachedTranslation('retry'), undefined)
  fetch.mock.mockImplementation(async () => Response.json({ translation: 'OK' }))
  assert.equal((await requestTranslation('retry', {})).translation, 'OK')
})

test('translation counts Unicode characters and rejects oversized text before sending', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ translation: 'OK' }))
  const text = '😀'.repeat(8000)
  assert.equal((await requestTranslation('allowed', { text: ' ' + text + ' ' })).translation, 'OK')
  assert.equal(JSON.parse(fetch.mock.calls[0].arguments[1].body).text, text)
  assert.equal((await requestTranslation('too-long', { text: text + '日' })).error, 'translationTooLong')
  assert.equal(fetch.mock.callCount(), 1)
})

test('validation, size, malformed output and timeout errors stay distinct', async t => {
  const fetch = t.mock.method(globalThis, 'fetch')
  for (const [status, error] of [[400, 'translationFailed'], [413, 'translationTooLong'],
    [422, 'translationTooLong'], [502, 'translationInvalid'], [504, 'translationTimeout']]) {
    fetch.mock.mockImplementation(async () => new Response(null, { status }))
    assert.equal((await requestTranslation('error', { text: 'Test' })).error, error)
  }
  fetch.mock.mockImplementation(async () => { throw new DOMException('Timed out', 'TimeoutError') })
  assert.equal((await requestTranslation('error', { text: 'Test' })).error, 'translationTimeout')
  assert.equal(cachedTranslation('error'), undefined)
})
