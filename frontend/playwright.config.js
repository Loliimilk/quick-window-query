import { defineConfig } from '@playwright/test'
import { env } from 'node:process'

const baseURL = env.QWQ_TEST_URL || 'http://127.0.0.1:15179'

export default defineConfig({
  testDir: './tests/e2e',
  outputDir: './node_modules/.cache/playwright-results',
  workers: 1,
  reporter: 'list',
  use: {
    baseURL,
    channel: env.QWQ_TEST_BROWSER || 'chrome',
    viewport: { width: 1600, height: 940 },
  },
  webServer: env.QWQ_TEST_URL ? undefined : {
    command: 'npm run dev -- --port 15179',
    url: baseURL,
  },
})
