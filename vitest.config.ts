import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [vue()],
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    exclude: ['test/browser/**', 'test/worker/**'],
    coverage: {
      provider: 'v8',
      include: ['src/server/**/*.ts', 'src/web/src/lib/{days,sources}.ts'],
      reporter: ['text-summary', 'lcov'],
      thresholds: { lines: 90, branches: 85 },
    },
  },
})
