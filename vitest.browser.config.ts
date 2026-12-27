import { defineConfig } from 'vitest/config'

// The built page (`npm run build` first) in a real browser, on a computer and on a phone.
export default defineConfig({
  test: { environment: 'node', include: ['test/browser/**/*.test.ts'], maxConcurrency: 4, testTimeout: 30_000, hookTimeout: 30_000 },
})
