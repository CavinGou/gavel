import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue()],
  server: {
    proxy: {
      '/gavel-ws': {
        target: 'ws://127.0.0.1:18002',
        ws: true,
      },
      '/public-api': {
        target: 'http://127.0.0.1:18002',
      },
      '/content-assets': {
        target: 'http://127.0.0.1:18002',
      },
    },
  },
  preview: {
    proxy: {
      '/gavel-ws': {
        target: 'ws://127.0.0.1:18002',
        ws: true,
      },
      '/public-api': {
        target: 'http://127.0.0.1:18002',
      },
      '/content-assets': {
        target: 'http://127.0.0.1:18002',
      },
    },
  },
})
