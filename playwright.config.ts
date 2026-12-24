import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  // Generous, because an Intel build on an Apple silicon Mac takes several seconds to start.
  expect: { timeout: 20_000 },
  // One copy of the app at a time, the way a person would run it: several fight over dragging and focus.
  // No retries: a test that fails once is a bug.
  workers: 1,
  reporter: 'list',
})
