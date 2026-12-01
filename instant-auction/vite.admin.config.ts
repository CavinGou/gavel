import { resolve } from 'node:path'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

const apiTarget = process.env.GAVEL_ADMIN_API_TARGET || 'http://127.0.0.1:18002'
const playerAssetTarget = process.env.GAVEL_PLAYER_ASSET_TARGET || 'http://127.0.0.1:4173'

export default defineConfig({
  plugins: [vue()],
  base: '/admin/',
  publicDir: false,
  server: {
    proxy: {
      '/admin-api': {
        target: apiTarget,
      },
      '/content-assets': {
        target: apiTarget,
      },
      '/icons': {
        target: playerAssetTarget,
      },
      '/images': {
        target: playerAssetTarget,
      },
    },
  },
  preview: {
    proxy: {
      '/admin-api': {
        target: apiTarget,
      },
      '/content-assets': {
        target: apiTarget,
      },
      '/icons': {
        target: playerAssetTarget,
      },
      '/images': {
        target: playerAssetTarget,
      },
    },
  },
  build: {
    outDir: 'dist-admin',
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(import.meta.dirname, 'admin.html'),
    },
  },
})
