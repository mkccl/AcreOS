import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  // Only server handlers read these. Never expose secrets as VITE_ variables.
  const names = [
    'ACREOS_GEMINI_ENABLED',
    'GEMINI_API_KEY',
    'GOOGLE_API_KEY',
    'GEMINI_MODEL',
    'GOOGLE_CLIENT_ID',
    'ACREOS_DEV_EMAIL',
    'ACREOS_ORIGIN',
    'ACREOS_DB_PATH',
  ]
  const env = loadEnv(mode, process.cwd(), names)
  for (const name of names) {
    if (env[name]) process.env[name] ??= env[name]
  }
  return {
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
