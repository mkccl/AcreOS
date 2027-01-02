import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode, command, isPreview }) => {
  // Only server handlers read these. Never expose secrets as VITE_ variables.
  const names = [
    'ACREOS_GEMINI_ENABLED',
    'GEMINI_API_KEY',
    'GOOGLE_API_KEY',
    'GEMINI_MODEL',
    'GEMINI_THINKING_LEVEL',
    'ACREOS_GEMINI_SITE_DAILY_LIMIT',
    'ACREOS_GEMINI_ACCOUNT_DAILY_LIMIT',
    'ACREOS_GEMINI_GUESTS_ENABLED',
    'ACREOS_GEMINI_GUEST_SITE_DAILY_LIMIT',
    'ACREOS_GEMINI_GUEST_DAILY_LIMIT',
    'ACREOS_GEMINI_COOLDOWN_SECONDS',
    'ACREOS_LEARN_GUEST_DAILY_LIMIT',
    'ACREOS_LEARN_GUESTS_DAILY_LIMIT',
    'ACREOS_LEARN_ACCOUNT_DAILY_LIMIT',
    'GOOGLE_CLIENT_ID',
    'ACREOS_DEV_EMAIL',
    'ACREOS_ORIGIN',
    'ACREOS_DB_PATH',
  ]
  const env = loadEnv(mode, process.cwd(), names)
  for (const name of names) {
    if (env[name]) process.env[name] ??= env[name]
  }
  const { VITE_LANDING_URL } = loadEnv(mode, process.cwd(), 'VITE_LANDING_URL')
  const local = command === 'serve' && !isPreview
  const landing = VITE_LANDING_URL || (local ? 'http://localhost:3101' : 'https://acreos.hivedale.com')
  return {
    define: { 'import.meta.env.VITE_LANDING_URL': JSON.stringify(new URL(landing).origin) },
    // Discover the worker's lazy runtimes up front so the first run doesn't reload the game.
    optimizeDeps: {
      include: [
        '@base-ui/react/popover',
        '@lezer/python',
        '@lezer/javascript',
        '@jitl/quickjs-singlefile-browser-release-sync',
        'quickjs-emscripten-core',
        'sucrase',
      ],
    },
    worker: { format: 'es' },
    resolve: { tsconfigPaths: true },
    plugins: [tailwindcss(), tanstackStart(), viteReact()],
  }
})
