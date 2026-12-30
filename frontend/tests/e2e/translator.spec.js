import { expect, test } from '@playwright/test'
import { checkPage, isolateServices } from './fixtures.js'

test.beforeEach(isolateServices)
test.afterEach(checkPage)

async function openTranslator(page) {
  const calls = []
  await page.route('**/api/translate', route => {
    const body = route.request().postDataJSON()
    calls.push(body)
    return route.fulfill({ json: { translation: body.target_language === 'ru' ? 'Привет' : 'Hello' } })
  })
  await page.goto('/')
  await page.locator('.capture-modes button').last().click()
  return { calls, input: page.locator('.quick-entry textarea'), rows: page.locator('.translation-restore') }
}

test('translator uses local model, swaps the translated text and remembers languages', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  const { calls, input } = await openTranslator(page)
  await input.fill('Hello')
  await expect(page.locator('.quick-result')).toHaveText('Привет')
  expect(calls[0]).toMatchObject({ text: 'Hello', source_language: 'en', target_language: 'ru', model: 'qwen2.5' })
  await page.locator('.quick-swap').click()
  await expect(input).toHaveValue('Привет')
  await expect(page.locator('.quick-result')).toHaveText('Hello')
  expect(calls[1]).toMatchObject({ source_language: 'ru', target_language: 'en' })
  await input.clear()
  await page.locator('.quick-source').click()
  await expect(page.locator('.quick-choose')).toHaveCount(16)
  await page.locator('[data-language="ja"] button').click()
  await page.reload()
  await expect(page.locator('.quick-source')).toHaveText('JA')
  await expect(page.locator('.quick-target')).toHaveText('EN')
  await expect(input).toHaveValue('')
})

test('favorites survive clearing history and restore without another request', async ({ page }) => {
  const { calls, input, rows } = await openTranslator(page)
  await input.fill('Hello')
  await expect(rows).toHaveCount(1)
  await page.locator('.history-actions [aria-pressed]').click()
  await input.fill('Hi')
  await expect(rows).toHaveCount(2)
  await page.reload()
  const tabs = page.locator('.history-tabs button')
  await tabs.last().click()
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('Hello')
  await tabs.first().click()
  const buttons = page.locator('.translation-history header > button')
  await buttons.first().click()
  await buttons.last().click()
  await page.reload()
  await expect(rows).toHaveCount(1)
  await rows.click()
  await expect(input).toHaveValue('Hello')
  await expect(page.locator('.quick-result')).toHaveText('Привет')
  expect(calls).toHaveLength(2)
  await page.locator('.history-actions button').nth(1).click()
  await expect.poll(() => page.evaluate(() => localStorage.getItem('qwq.notes.v1') || '')).toContain('Привет')
})
