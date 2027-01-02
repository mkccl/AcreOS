import { defineConfig, loadEnv } from 'vite'

import { renderChangelog } from './src/changelog/render.ts'

export default defineConfig(({ mode, command, isPreview }) => {
  const { VITE_GAME_URL } = loadEnv(mode, process.cwd(), 'VITE_GAME_URL')
  const local = command === 'serve' && !isPreview
  const game = new URL(VITE_GAME_URL || (local ? 'http://localhost:3100' : 'https://play.acreos.hivedale.com'))
    .origin

  return {
    define: { 'import.meta.env.VITE_GAME_URL': JSON.stringify(game) },
    build: {
      rolldownOptions: { input: { index: 'index.html', changelog: 'changelog.html' } },
    },
    plugins: [
      {
        name: 'acreos-changelog',
        transformIndexHtml: (html) => html.replace('<!-- changelog -->', () => renderChangelog(game)),
      },
    ],
  }
})
