import { defineConfig } from 'vitest/config'

// What `npm run build` made: the page in a real browser, on a computer and on a phone, and the Worker in Cloudflare's
// own runtime.
export default defineConfig({
  test: { environment: 'node', include: ['test/browser/**/*.test.ts', 'test/worker/**/*.test.ts'], maxConcurrency: 4, testTimeout: 30_000, hookTimeout: 30_000 },
})
