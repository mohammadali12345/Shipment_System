import { defineConfig } from 'vitest/config'
import path from 'node:path'

const integration = process.env.RUN_DB_INTEGRATION === '1'

export default defineConfig({
  resolve: {
    alias: {
      '@prisma/client': path.resolve(__dirname, '../node_modules/@prisma/client'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/tests/**/*.test.ts'],
    setupFiles: ['src/tests/setupEnv.ts'],
    // Refuses to run write-based tests unless the live connection is the isolated test database.
    globalSetup: ['src/tests/globalSetup.ts'],
    // Integration suites each build Fastify + Argon2 login. Under default parallel
    // workers, login alone can exceed Vitest's 5s default and flake (not API slowness).
    testTimeout: integration ? 20_000 : 5_000,
    hookTimeout: integration ? 60_000 : 10_000,
    // The integration suites share one database and assert on counts and totals, so files
    // must not run at the same time (parallel runs made them disturb each other).
    ...(integration ? { fileParallelism: false, maxWorkers: 1 } : {}),
  },
})
