import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  // Only the server function reads these. Never expose the key as a VITE_ variable.
  const env = loadEnv(mode, process.cwd(), ['GEMINI_', 'GOOGLE_API_KEY'])
  for (const name of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GEMINI_MODEL']) {
    if (env[name]) process.env[name] ??= env[name]
  }
  return {
    // Discover the worker's lazy runtimes up front so the first run doesn't reload the game.
    optimizeDeps: {
      include: [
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
