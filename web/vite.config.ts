import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    // версия для Sentry: короткий SHA коммита при сборке на Cloudflare
    'import.meta.env.VITE_RELEASE': JSON.stringify(process.env.WORKERS_CI_COMMIT_SHA?.slice(0, 7) ?? ''),
  },
})
