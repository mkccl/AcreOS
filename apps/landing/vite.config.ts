import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode, command, isPreview }) => {
  const { VITE_GAME_URL } = loadEnv(mode, process.cwd(), 'VITE_GAME_URL')
  const local = command === 'serve' && !isPreview
  const game = VITE_GAME_URL || (local ? 'http://localhost:3100' : 'https://acreos.hivedale.com')

  return {
    define: { 'import.meta.env.VITE_GAME_URL': JSON.stringify(new URL(game).origin) },
  }
})
