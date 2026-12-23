import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  // Generous, because an Intel build on an Apple silicon Mac takes several seconds to start.
  expect: { timeout: 20_000 },
  // Build machines start one copy at a time, the way a person would. No retries: a launch that fails once is a bug.
  workers: process.env.CI ? 1 : 3,
  fullyParallel: true,
  reporter: 'list',
})
