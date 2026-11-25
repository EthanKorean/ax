import { defineConfig } from '@playwright/test'

// 시험 전용 포트(실행 중인 앱 7100/7101 과 겹치지 않는다). 백엔드는 가짜 LLM 이라 비용이 들지 않는다.
const FRONT = 7110
const BACK = 7111

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  outputDir: 'test-results',
  use: { baseURL: `http://127.0.0.1:${FRONT}`, locale: 'ko-KR', trace: 'retain-on-failure' },
  webServer: [
    {
      command: `../backend/.venv/bin/python -m uvicorn app.main:create_app --factory --host 127.0.0.1 --port ${BACK}`,
      cwd: '../backend',
      url: `http://127.0.0.1:${BACK}/api/health`,
      reuseExistingServer: false,
      env: {
        AX_FRONTEND_PORT: String(FRONT),
        AX_LLM: 'fake',
        GEMINI_API_KEY: '',
        ANTHROPIC_API_KEY: '',
        AX_CACHE_DIR: 'off',
        AX_RESULTS_DIR: process.env.AX_E2E_RESULTS ?? '',
      },
    },
    {
      command: 'npx vite',
      url: `http://127.0.0.1:${FRONT}`,
      reuseExistingServer: false,
      env: { AX_FRONTEND_PORT: String(FRONT), AX_BACKEND_PORT: String(BACK) },
    },
  ],
})
