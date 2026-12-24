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

test.beforeEach(async ({ page }) => {
  // Keep the browser isolated from screen capture, model downloads and inference.
  await page.route(url => url.pathname.startsWith('/api/'), route => {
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

test('changing style translates the same capture again', async ({ page }) => {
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

test('unsaved draft survives a failed write and retry persists it', async ({ page }) => {
  await page.goto('/')
  await page.locator('#buttonnote').click()
  await page.locator('.notes-explorer-actions button').first().click()
  await page.locator('.notes-title-input').fill('Recovery')
  const editor = page.locator('.cm-content')
  await editor.click()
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
  await expect(editor).toContainText('New draft')
  await page.evaluate(() => window.restoreStorage())
  await retry.click()
  await expect(retry).toHaveCount(0)
  await page.reload()
  await page.locator('#buttonnote').click()
  await expect(editor).toContainText('New draft')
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
