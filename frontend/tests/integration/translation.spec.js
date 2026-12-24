import { expect, test } from '@playwright/test'

test.afterEach(async ({ page }) => {
  expect(await page.pageErrors()).toEqual([])
})

test('capture controls and model inventory reach the running services', async ({ page, request }) => {
  const inventory = page.waitForResponse('**/api/llm/models')
  await page.goto('/')
  const { models } = await (await inventory).json()
  expect(models.filter(model => model.available).map(model => model.id)).toEqual(['qwen2.5'])
  const button = page.locator('.capture-button')
  for (const active of [true, false]) {
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', String(active))
    const state = await request.get('/api/capture')
    expect(await state.json()).toMatchObject({ active, bounds_ready: false })
  }
})

async function supplyFrame(page, lines) {
  // The backend owns the revision even when the frame comes from a fixture.
  const { revision } = await (await page.request.get('/api/capture')).json()
  await page.route('**/api/ocr-result', route => route.fulfill({
    json: { revision, lines, text: lines.join(' ') },
  }))
}

test('a multiline frame reaches Python through Go and renders in the browser', async ({ page }) => {
  await supplyFrame(page, ['Level 3', 'Next turn'])
  const response = page.waitForResponse('**/api/translate')
  await page.goto('/')
  const result = await response
  expect(result.status()).toBe(200)
  expect(result.request().postDataJSON()).toMatchObject({
    model: 'qwen2.5', target_language: 'ru', translation_style: 'auto', text: 'Level 3\nNext turn',
  })
  await expect(page.locator('.capture-llm-translation')).toHaveText('Received: Level 3 Next turn')
  expect((await result.json()).translation).toBe('Received: Level 3\nNext turn')
})

test('truncated generation reaches the UI as 422 and can be retried', async ({ page }) => {
  await supplyFrame(page, ['Retry once'])
  const failed = page.waitForResponse('**/api/translate')
  await page.goto('/')
  expect((await failed).status()).toBe(422)
  const retry = page.locator('.capture-translation-retry')
  await expect(retry).toBeVisible()
  await expect(page.locator('.capture-llm-translation')).toHaveCount(0)
  await retry.click()
  await expect(page.locator('.capture-llm-translation')).toHaveText('Received: Retry once')
  await expect(retry).toHaveCount(0)
})

test('validation and model errors keep their status and JSON detail through the proxy', async ({ request }) => {
  for (const [payload, status] of [
    [{ target_language: 'invalid' }, 400],
    [{ text: '字'.repeat(8001) }, 413],
    [{ text: 'Malformed response' }, 502],
    [{ model: 'gemma2' }, 503],
  ]) {
    const result = await request.post('/api/translate', { data: { model: 'qwen2.5', text: 'Hello', ...payload } })
    expect(result.status()).toBe(status)
    expect(await result.json()).toMatchObject({ detail: expect.any(String) })
  }
})
