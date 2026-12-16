// E2E (Playwright): `npm run e2e`. Сайт запускается локально с подменённым адресом Supabase,
// ответы базы — из e2e/fake-backend.ts. Настоящая БД и Telegram не трогаются.
import { defineConfig, devices } from '@playwright/test'
import { FAKE_SUPABASE } from './e2e/fake-backend.ts'

const PORT = 5180

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'ru-RU',
    timezoneId: 'Asia/Almaty',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'телефон', use: { ...devices['Pixel 7'] } },
    { name: 'компьютер', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort --bypass-lock`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    // переменные процесса важнее .env.local — сайт ходит в заглушку
    env: { VITE_SUPABASE_URL: FAKE_SUPABASE, VITE_SUPABASE_ANON_KEY: 'e2e-anon-key' },
  },
})
