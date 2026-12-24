import { defineConfig } from '@playwright/test'
import base from './playwright.config.js'

const api = '127.0.0.1:19743'
const translator = '19745'
const baseURL = 'http://127.0.0.1:15189'

export default defineConfig({
  ...base,
  testDir: './tests/integration',
  use: { ...base.use, baseURL },
  webServer: [
    {
      command: 'python -m python.tests.integration_server',
      cwd: '..',
      env: { QWQ_LLM_PORT: translator, QWQ_LLM_GPU_LAYERS: '0' },
      url: `http://127.0.0.1:${translator}/health`,
    },
    {
      command: 'go run -mod=readonly ./cmd/app',
      cwd: '../backend',
      env: { QWQ_API_ADDR: api, QWQ_LLM_PORT: translator, QWQ_OCR_PORT: '19744' },
      url: `http://${api}/health`,
      timeout: 120_000,
    },
    {
      command: 'npm run dev -- --port 15189',
      env: { QWQ_API_ADDR: api },
      url: baseURL,
    },
  ],
})
