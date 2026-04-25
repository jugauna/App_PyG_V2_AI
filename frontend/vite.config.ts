import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
const apiProxy = {
  '/api': {
    target: 'http://127.0.0.1:8000',
    changeOrigin: true,
  },
} as const

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: { ...apiProxy },
  },
  /** Sin esto, `vite preview` devuelve 404 en /api/* aunque `npm run dev` funcione. */
  preview: {
    proxy: { ...apiProxy },
  },
})
