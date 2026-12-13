import { defineConfig } from '@playwright/test'
import { randomBytes } from 'node:crypto'

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:5174',
    channel: process.env.PW_CHANNEL || undefined,
    timezoneId: 'Asia/Kolkata',
  },
  webServer: [
    {
      cwd: '../server',
      command: 'uv run --locked python ../client/e2e/serve.py',
      env: { PYTHONPATH: '.', JWT_SECRET: randomBytes(32).toString('hex') },
      url: 'http://127.0.0.1:8011/health',
    },
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 5174 --strictPort',
      env: { API_TARGET: 'http://127.0.0.1:8011' },
      url: 'http://127.0.0.1:5174',
    },
  ],
})
