import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// The page. `npm run dev:web` serves it with reload and sends /api to the Worker of `npm run dev`.
export default defineConfig({
  root: 'src/web',
  plugins: [vue()],
  build: { outDir: '../../dist/web', emptyOutDir: true },
  server: { proxy: { '/api': 'http://localhost:8787' } },
})
