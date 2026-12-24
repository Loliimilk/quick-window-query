import assert from 'node:assert/strict'
import test from 'node:test'
import { checkModelSpace, requestModelInventory } from '../../src/api/models.js'

test('inventory requests share a pending response, disk checks always use fresh data', async t => {
  const inventory = { models: [{ id: 'a', available: true }] }
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(inventory))
  const pending = requestModelInventory()
  assert.equal(requestModelInventory(), pending)
  fetch.mock.mockImplementation(async () => Response.json({
    free_bytes: 0, required_bytes: { a: 12 }, storage_drive: 'D:',
  }))
  assert.deepEqual(await checkModelSpace('a'), { free: 0, required: 12, drive: 'D:' })
  assert.deepEqual(await pending, inventory)
  assert.equal(fetch.mock.callCount(), 2)
})

test('invalid or missing disk measurements cannot authorize installation', async t => {
  const fetch = t.mock.method(globalThis, 'fetch')
  for (const [free, required] of [[undefined, 1], [-1, 1], [10, 0], [10, undefined], ['10', 1]]) {
    fetch.mock.mockImplementation(async () => Response.json({
      free_bytes: free, required_bytes: { a: required },
    }))
    await assert.rejects(checkModelSpace('a'), /Invalid disk space/)
  }
})
