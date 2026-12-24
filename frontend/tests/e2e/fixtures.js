import { expect } from '@playwright/test'

export const inventory = {
  models: [
    { id: 'qwen2.5', available: true },
    { id: 'llama3.1', available: false },
    { id: 'gemma2', available: false },
  ],
  required_bytes: { 'llama3.1': 8 * 1024 ** 3 },
  free_bytes: 10 * 1024 ** 3,
}

export async function isolateServices({ context }) {
  // Keep the browser isolated from screen capture, model downloads and inference.
  await context.route(url => url.pathname.startsWith('/api/'), route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/ocr-result') return route.fulfill({ status: 204 })
    if (path === '/api/llm/models') return route.fulfill({ json: inventory })
    return route.fulfill({ json: { active: false, processing: false } })
  })
}

export async function checkPage({ page }) {
  expect((await page.pageErrors()).map(error => error.message)).toEqual([])
  await expect(page.locator('vite-error-overlay')).toHaveCount(0)
}
