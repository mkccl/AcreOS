import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { test } from 'node:test'
import { createServer } from 'vite'
import { demoProgress } from '../src/game/demo.ts'

test('the field dock exposes all seven farm actions with their bundled icons', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    cacheDir: 'node_modules/.vite-test',
    optimizeDeps: { noDiscovery: true },
    resolve: { tsconfigPaths: true },
    server: { middlewareMode: true, hmr: false, ws: false },
  })
  t.after(() => vite.close())
  const { default: Game } = await vite.ssrLoadModule('/src/game/Game.tsx')
  const html = renderToStaticMarkup(
    createElement(Game, {
      slot: null,
      save: { name: 'Clover', progress: demoProgress() },
    }),
  )
  const dock = html.match(/class="farmDock[^"]*"([\s\S]*?)<\/nav>/)?.[1]
  assert.ok(dock)
  const buttons = [...dock.matchAll(/<button[^>]+aria-label="([^"]+)"[^>]*><img src="([^"]+)"/g)]
  assert.deepEqual(
    buttons.map(([, label]) => label),
    ['Contracts', 'Crops', 'Fleet', 'Storage', 'Production', 'Shop', 'Schedules'],
  )
  for (const [, label, path] of buttons) {
    assert.ok(existsSync(new URL('../public' + path, import.meta.url)), label + ' needs an icon')
  }
  assert.match(dock, /Storage 40/)
})
