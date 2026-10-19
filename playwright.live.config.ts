import { defineConfig, devices } from '@playwright/test'

/**
 * Browser tests against the LIVE staging address (not the isolated stack). They use only the temporary QA accounts and
 * create "QA Test" records; run them with:  npx playwright test -c playwright.live.config.ts
 */
export default defineConfig({
  testDir: './e2e-live',
  timeout: 180_000,
  expect: { timeout: 30_000 },
  workers: 1,
  reporter: [['list']],
  use: { baseURL: process.env.STAGING_URL ?? 'https://ship-erp-staging.pages.dev', trace: 'off', acceptDownloads: true },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
  ],
})
