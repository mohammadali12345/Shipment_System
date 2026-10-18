import { defineConfig, devices } from '@playwright/test'

/**
 * Browser tests change data, so they only run against the ISOLATED test stack (screens 5175, API 3002, test database).
 * Start it with:  powershell -File scripts/start-isolated-stack.ps1
 * Before any test runs, e2e/globalSetup.ts refuses to continue if the address is the real application.
 */
const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5175'

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/globalSetup.ts',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  // Serial workers avoid login rate-limit flakes under Argon2 + global API rate limits.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL,
    trace: 'on-first-retry',
    acceptDownloads: true,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
})
