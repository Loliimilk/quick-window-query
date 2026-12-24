import assert from 'node:assert/strict'
import test from 'node:test'
import { checkModelSpace, requestModelInventory } from '../../src/api/models.js'
import { getModelFits } from '../../src/features/settings/modelSuitability.js'

function firstFit(devices) {
  return getModelFits({
    total_ram_gib: 8, cpu_threads: 16, cpu_cores: 8, cpu_max_clock_mhz: 3500,
    nvidia_gpus: [{ name: 'Detected only', total_vram_gib: 24 }],
    accelerated_gpus: devices,
  })[0]
}

test('only dedicated layers assigned by the runtime reduce RAM requirements', () => {
  const dedicated = layers => ({
    name: 'AMD', total_vram_gib: 12, free_vram_gib: 8,
    offload: { 'qwen2.5': { layers, total_layers: 29 } },
  })
  const cpu = firstFit([])
  assert.equal(cpu.fit, 'insufficient')
  assert.equal(cpu.gpu, 'noAcceleration')
  assert.equal(firstFit(null).gpu, 'unverified')
  assert.equal(firstFit([{ name: 'Old inventory', total_vram_gib: 12 }]).gpu, 'unverified')
  const shared = firstFit([{ ...dedicated(29), shared: true }])
  assert.equal(shared.gpu, 'shared')
  assert.equal(shared.coverage, cpu.coverage)
  assert.equal(firstFit([dedicated(0)]).coverage, cpu.coverage)
  const partial = firstFit([dedicated(5)])
  assert.equal(partial.gpu, 'partial')
  assert.equal(partial.ram, 'low')
  const full = firstFit([dedicated(29)])
  assert.equal(full.gpu, 'enough')
  assert.equal(full.ram, 'enough')
  assert.equal(full.fit, 'ideal')
})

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
