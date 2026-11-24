import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const frontendPort = Number(process.env.AX_FRONTEND_PORT ?? 7100)
const backendPort = Number(process.env.AX_BACKEND_PORT ?? 7101)

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: frontendPort,
    strictPort: true,
    proxy: { '/api': `http://127.0.0.1:${backendPort}` },
  },
})
