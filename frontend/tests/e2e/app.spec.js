import { expect, test } from '@playwright/test'

const inventory = {
  models: [
    { id: 'qwen2.5', available: true },
    { id: 'llama3.1', available: false },
    { id: 'gemma2', available: false },
  ],
  required_bytes: { 'llama3.1': 8 * 1024 ** 3 },
  free_bytes: 10 * 1024 ** 3,
}

test.beforeEach(async ({ context }) => {
  // Keep the browser isolated from screen capture, model downloads and inference.
  await context.route(url => url.pathname.startsWith('/api/'), route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/ocr-result') return route.fulfill({ status: 204 })
    if (path === '/api/llm/models') return route.fulfill({ json: inventory })
    return route.fulfill({ json: { active: false, processing: false } })
  })
})

test.afterEach(async ({ page }) => {
  expect((await page.pageErrors()).map(error => error.message)).toEqual([])
  await expect(page.locator('vite-error-overlay')).toHaveCount(0)
})

test('capture assets survive reload and all sections open', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.capture-button')).toBeVisible()
  await page.reload()
  await expect(page.locator('.add-dictionary img').first()).toBeVisible()
  await expect.poll(() => page.evaluate(() =>
    Array.from(document.images).every(image => image.complete && image.naturalWidth > 0)
  )).toBe(true)
  await page.locator('#buttonsettings').click()
  await expect(page.locator('.settings-page')).toBeVisible()
  await page.locator('#buttondirectory').click()
  await expect(page.locator('.pages h1')).toBeVisible()
  await page.locator('#buttonnote').click()
  await expect(page.locator('.notes-page')).toBeVisible()
  await page.locator('#buttonlogo').click()
  await expect(page.locator('.capture-button')).toBeVisible()
})

test('moving the capture area clears the old frame and ignores late OCR', async ({ page }) => {
  let revision = 1
  let frame = { revision, text: 'Previous area' }
  const requests = []
  await page.route('**/api/capture', route => route.fulfill({
    json: { active: true, bounds_ready: true, processing: false, revision },
  }))
  await page.route('**/api/ocr-result', route => route.fulfill(frame ? { json: frame } : { status: 204 }))
  await page.route('**/api/translate', route => {
    requests.push(route.request().postDataJSON().text)
    return route.fulfill({ json: { translation: 'OK' } })
  })
  await page.goto('/')
  const text = page.locator('.default-text')
  await expect(text).toContainText('Previous area')
  revision++
  frame = null
  await expect(text).not.toContainText('Previous area')
  frame = { revision: 1, text: 'Late reply' }
  await page.waitForResponse(response => response.url().endsWith('/api/ocr-result'))
  await page.waitForTimeout(1400)
  await expect(text).not.toContainText('Late reply')
  expect(requests).not.toContain('Late reply')
  frame = { revision, text: 'Current area' }
  await expect(text).toContainText('Current area')
  await expect.poll(() => requests).toContain('Current area')
})

test('translation timeout shows a retry action and never caches the error', async ({ page }) => {
  const text = 'Try this again'
  const attempts = []
  await page.route('**/api/ocr-result', route => route.fulfill({ json: { text } }))
  await page.route('**/api/translate', route => {
    attempts.push(route.request().postDataJSON().text)
    if (attempts.length === 1) return route.fulfill({ status: 504, json: { detail: 'Timeout' } })
    return route.fulfill({ json: { translation: 'Успешный повтор' } })
  })
  await page.goto('/')
  const retry = page.locator('.capture-translation-retry')
  await expect(page.getByText(/translation timed out|время ожидания перевода/i)).toBeVisible()
  await retry.click()
  await expect(page.getByText('Успешный повтор').first()).toBeVisible()
  await expect(retry).toHaveCount(0)
  expect(attempts).toEqual([text, text])
})

test('changing style translates once and returning from settings keeps the style', async ({ page }) => {
  const text = 'Hello again'
  const requests = []
  await page.route('**/api/ocr-result', route => route.fulfill({ json: { text } }))
  await page.route('**/api/translate', route => {
    requests.push(route.request().postDataJSON())
    return route.fulfill({ json: { translation: 'И снова привет' } })
  })
  await page.goto('/')
  await expect.poll(() => requests.length).toBe(1)
  const menu = page.locator('.capture-style-menu').first()
  await menu.locator('summary').click()
  await menu.locator('button').nth(1).click()
  await expect.poll(() => requests.length).toBe(2)
  expect(requests[0]).toMatchObject({ text, translation_style: 'auto' })
  expect(requests[1]).toMatchObject({ text, translation_style: 'academic' })
  await page.locator('#buttonsettings').click()
  await expect(page.locator('.settings-page')).toBeVisible()
  await page.locator('#buttonlogo').click()
  await expect(menu.locator('button').nth(1)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.default-text')).toContainText(text)
  // Allow the OCR settle timer to fire before checking for a duplicate request.
  await page.waitForTimeout(1500)
  expect(requests).toHaveLength(2)
})

test('two tabs can create and edit separate notes without overwriting each other', async ({ page, context }) => {
  const second = await context.newPage()
  const tabs = [page, second]
  await Promise.all(tabs.map(async tab => {
    await tab.goto('/')
    await tab.locator('#buttonnote').click()
    await expect(tab.locator('.notes-page')).toBeVisible()
  }))
  await Promise.all(tabs.map(async (tab, i) => {
    await tab.locator('.notes-explorer-actions button').first().click()
    await tab.locator('.notes-title-input').fill('Tab ' + i)
    await tab.locator('.cm-content').fill('Draft ' + i)
  }))
  for (const tab of tabs) {
    await expect(tab.locator('.notes-file-open[title="Tab 0"]')).toBeVisible()
    await expect(tab.locator('.notes-file-open[title="Tab 1"]')).toBeVisible()
    await expect(tab.locator('.notes-save-error')).toHaveCount(0)
  }
  await page.reload()
  await page.locator('#buttonnote').click()
  for (const i of [0, 1]) {
    await page.locator(`.notes-file-open[title="Tab ${i}"]`).click()
    await expect(page.locator('.cm-content')).toContainText('Draft ' + i)
  }
  expect(await second.pageErrors()).toEqual([])
})

test('malformed note text blocks writes and retry leaves the original intact', async ({ page }) => {
  const raw = JSON.stringify([{ id: 'a', text: 'Valid' }, { id: 'b', text: { draft: 'Keep' } }])
  await page.addInitScript(value => localStorage.setItem('qwq.notes.v1', value), raw)
  await page.goto('/')
  await page.locator('#buttonnote').click()
  const alert = page.locator('main [role=alert]')
  await expect(alert).toBeVisible()
  await alert.locator('button').click()
  await expect(page.locator('.notes-page')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('qwq.notes.v1'))).toBe(raw)
  await page.evaluate(() => localStorage.setItem('qwq.notes.v1', '[{"id":"a","text":"Valid"}]'))
  await alert.locator('button').click()
  await expect(page.locator('.notes-page')).toBeVisible()
})

test('a new hardware scan refreshes the selected GPU and assigned layers', async ({ page }) => {
  let layers = 29
  await page.route('**/api/system-info', route => route.fulfill({ json: {
    total_ram_gib: 8, cpu: 'CPU', cpu_cores: 8, cpu_threads: 16,
    nvidia_gpus: [{ name: 'Other GPU', total_vram_gib: 24 }],
  } }))
  await page.route('**/api/llm/models', route => route.fulfill({ json: {
    ...inventory,
    accelerated_gpus: [{
      name: 'Selected GPU', total_vram_gib: 8, free_vram_gib: layers ? 8 : 0,
      offload: { 'qwen2.5': { layers, total_layers: 29 } },
    }],
  } }))
  await page.goto('/')
  await page.locator('#buttonsettings').click()
  await page.locator('.settings-hardware summary').click()
  await expect(page.locator('.settings-hardware-facts')).toContainText('Selected GPU')
  const first = page.locator('.settings-suitability-marker').first()
  await expect(first).toHaveClass(/is-ideal/)
  layers = 0
  await page.locator('.settings-hardware-refresh').click()
  await expect(first).toHaveClass(/is-insufficient/)
  await expect(first).toHaveAttribute('aria-label', /low VRAM|мало видеопамяти/i)
})

test('download stays disabled until retry confirms enough free space', async ({ page }) => {
  await page.goto('/')
  await page.locator('#buttonsettings').click()
  const download = page.locator('.settings-model-action.is-download').first()
  await expect(download).toBeVisible()
  let data = { models: inventory.models }
  await page.route('**/api/llm/models', route => route.fulfill({ json: data }))
  await download.click()
  const confirm = page.locator('.settings-model-confirm-action')
  const alert = page.locator('.settings-model-confirm [role=alert]')
  await expect(alert).toBeVisible()
  await expect(confirm).toBeDisabled()
  data = { ...inventory, free_bytes: 6 * 1024 ** 3 }
  await page.locator('.settings-model-confirm-cancel:not([data-initial-focus])').click()
  await expect(alert).toContainText(/2[.,]0/)
  await expect(confirm).toBeDisabled()
  await page.keyboard.press('Escape')
  data = inventory
  await download.click()
  await expect(confirm).toBeEnabled()
  await expect(alert).toHaveCount(0)
})

test('model download can be cancelled at zero progress and reports a later disk shortage', async ({ page }) => {
  const actions = []
  let state = {}
  await page.route('**/api/llm/models', route => {
    if (route.request().method() === 'POST') {
      const { action, model } = route.request().postDataJSON()
      actions.push([action, model])
      if (action === 'cancel') state = { job: 'cancelled' }
      else if (actions.length === 1) state = { job: 'downloading', progress: 0 }
      else state = { job: 'failed', error_status: 507 }
      return route.fulfill({ json: { ok: true } })
    }
    const models = inventory.models.map(item => item.id === 'llama3.1' ? { ...item, ...state } : item)
    return route.fulfill({ json: { ...inventory, models } })
  })
  await page.goto('/')
  await page.locator('#buttonsettings').click()
  const start = async () => {
    await page.locator('.settings-model-action.is-download').first().click()
    await page.locator('.settings-model-confirm-action').click()
  }
  await start()
  const cancel = page.locator('.settings-model-action.is-progress')
  await cancel.click()
  await expect(cancel).toHaveCount(0)
  expect(actions).toEqual([['download', 'llama3.1'], ['cancel', 'llama3.1']])
  const error = page.locator('.settings-inline-error')
  await expect(error).toHaveCount(0)
  await start()
  await expect(error).toContainText(/disk|диске/i)
  await expect(cancel).toHaveCount(0)
})

test('retry saves the draft without overwriting a note added in another tab', async ({ page, context }) => {
  await page.goto('/')
  await page.locator('#buttonnote').click()
  await page.locator('.notes-explorer-actions button').first().click()
  await page.locator('.notes-title-input').fill('Recovery')
  const editor = page.locator('.cm-content')
  await editor.click()
  await expect.poll(() => page.evaluate(() =>
    JSON.parse(localStorage.getItem('qwq.notes.v1')).some(note => note.title === 'Recovery')
  )).toBe(true)
  await page.evaluate(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'qwq.notes.v1') throw new DOMException('Full', 'QuotaExceededError')
      return original.call(this, key, value)
    }
    window.restoreStorage = () => { Storage.prototype.setItem = original }
  })
  await page.keyboard.insertText('New draft')
  const retry = page.locator('.notes-save-error button')
  await expect(retry).toBeVisible()
  const second = await context.newPage()
  await second.goto('/')
  await second.locator('#buttonnote').click()
  await second.locator('.notes-explorer-actions button').first().click()
  await second.locator('.notes-title-input').fill('Other tab')
  await expect.poll(() => page.evaluate(() =>
    JSON.parse(localStorage.getItem('qwq.notes.v1')).some(note => note.title === 'Other tab')
  )).toBe(true)
  await expect(editor).toContainText('New draft')
  await expect(retry).toBeVisible()
  await page.evaluate(() => window.restoreStorage())
  await retry.click()
  await expect(retry).toHaveCount(0)
  await page.reload()
  await page.locator('#buttonnote').click()
  await expect(page.locator('.notes-file-open[title="Other tab"]')).toBeVisible()
  await page.locator('.notes-file-open[title="Recovery"]').click()
  await expect(editor).toContainText('New draft')
  expect(await second.pageErrors()).toEqual([])
})

test('mobile notes explorer can be opened and closed', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.locator('#buttonnote').click()
  const toggle = page.locator('.notes-mobile-list-button')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await page.locator('.notes-mobile-close-button').click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
})
