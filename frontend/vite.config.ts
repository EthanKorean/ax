import react from '@vitejs/plugin-react'
import { createLogger, defineConfig } from 'vite'

const frontendPort = Number(process.env.AX_FRONTEND_PORT ?? 7100)
const backendPort = Number(process.env.AX_BACKEND_PORT ?? 7101)

// 탭을 닫을 때 생기는 정상 'ws proxy socket error' 만 거른다
const logger = createLogger()
const logError = logger.error
logger.error = (msg, options) => {
  if (msg.includes('ws proxy socket error')) return
  logError(msg, options)
}

export default defineConfig({
  customLogger: logger,
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: frontendPort,
    strictPort: true,
    proxy: {
      '/api': `http://127.0.0.1:${backendPort}`,
      '/ws': {
        target: `ws://127.0.0.1:${backendPort}`, // 서버 상태를 밀어 주는 웹소켓
        ws: true,
        // 정상 끊김(ECONNRESET)은 로그에서 뺀다
        configure: (proxy) => {
          proxy.on('error', (err) => {
            if ((err as NodeJS.ErrnoException).code !== 'ECONNRESET') console.error('ws proxy error', err.message)
          })
        },
      },
    },
  },
})
