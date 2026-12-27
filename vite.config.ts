import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// The page. `npm run dev:web` serves it with reload and sends /api to the Worker of `npm run dev`.
export default defineConfig({
  root: 'src/web',
  plugins: [vue(), tailwindcss()],
  // Files are never written into the styles or scripts: the Content-Security-Policy allows the app's own files only.
  build: { outDir: '../../dist/web', emptyOutDir: true, assetsInlineLimit: 0 },
  server: { proxy: { '/api': 'http://localhost:8787' } },
})
