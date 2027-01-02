import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { after, test } from 'node:test'
import { createServer } from 'vite'
import { demoProgress } from '../src/game/demo.ts'
import { initial } from '../src/game/farm.ts'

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
after(() => vite.close())
const { GameSettings } = await vite.ssrLoadModule('/src/game/GameSettings.tsx')

test('the field dock ends with the seed rack of a saved farm and a settings gear', async () => {
  const { default: Game } = await vite.ssrLoadModule('/src/game/Game.tsx')
  const actions = ['Contracts', 'Crops', 'Fleet', 'Storage', 'Production', 'Shop', 'Schedules']
  function render(props) {
    const html = renderToStaticMarkup(createElement(Game, props))
    const dock = html.match(/class="farmDock[^"]*"([\s\S]*?)<\/nav>/)?.[1]
    assert.ok(dock)
    const buttons = [...dock.matchAll(/<button[^>]+aria-label="([^"]+)"[^>]*><img src="([^"]+)"/g)]
    for (const [, label, path] of buttons) {
      assert.ok(existsSync(new URL('../public' + path, import.meta.url)), label + ' needs an icon')
    }
    assert.match(
      dock,
      /aria-label="Settings"[^>]*><svg[^>]*lucide-settings[\s\S]*<span class="farmNavLabel"><span>Settings<\/span><\/span><\/button>$/,
    )
    assert.equal(html.match(/aria-label="Settings"/g)?.length, 1)
    return { dock, labels: buttons.map(([, label]) => label) }
  }
  // Demo farms are never saved, so they have no achievements to collect.
  const demo = render({ slot: null, save: { name: 'Clover', progress: demoProgress() } })
  assert.deepEqual(demo.labels, actions)
  assert.match(demo.dock, /Storage 40/)

  const progress = {
    farm: { ...initial(), served: ['bakery'], deliveries: 1, contract: null, day: 4 },
    code: '',
    language: 'python',
    speed: 1,
    follow: true,
  }
  const save = { name: 'Clover', createdAt: 1, lastPlayedAt: 1, progress }
  const farm = render({ slot: 'sprout', save, store: {}, onExit() {} })
  assert.deepEqual(farm.labels, [...actions, 'Seed rack'])
  assert.match(farm.dock, /class="rackCount">1</)
})

function settings({ muted = false, running = false, ...props } = {}) {
  return renderToStaticMarkup(
    createElement(GameSettings, {
      slot: 'sprout',
      name: 'Clover Hill',
      saveStatus: 'saved',
      sim: {
        farm: initial('A9WC5U', 2),
        sound: { muted, music: true },
        following: false,
        acceleration: 'software',
        running,
      },
      ...props,
    }),
  )
}

test('muting sound disables music without changing its preference', () => {
  const switches = (muted) => settings({ muted }).match(/<button[^>]*role="switch"[^>]*>/g)
  const [sound, music, camera] = switches(true)
  assert.match(sound, /aria-checked="false"/)
  assert.match(music, /aria-checked="true"/)
  assert.match(music, /disabled/)
  assert.doesNotMatch(camera, /disabled/)
  assert.doesNotMatch(switches(false)[1], /disabled/)
})

test('farm settings keep quit available during a run and separate it from reset', () => {
  const html = settings()
  assert.match(html, /Copy farm seed/)
  assert.match(html, /Software rendering/)
  assert.match(html, /<footer[^>]*>.*Manage save &amp; exit.*Quit to main menu/)
  assert.doesNotMatch(html, /<footer[^>]*>.*role="status"|Saved in this browser/)
  assert.match(settings({ saveStatus: 'saving' }), /role="status".*Saving…/)
  assert.doesNotMatch(html, /<footer[^>]*>.*Reset farm/)
  const running = settings({ running: true })
  const buttons = running.match(/<button[^>]*>.*?<\/button>/g)
  assert.match(
    buttons.find((b) => b.includes('Reset farm')),
    /disabled/,
  )
  assert.match(
    buttons.find((b) => b.includes('Manage save')),
    /disabled/,
  )
  assert.doesNotMatch(
    buttons.find((b) => b.includes('Stop run &amp; quit')),
    /disabled/,
  )
})

test('a failed save offers recovery and a demo never claims to save', () => {
  const failed = settings({ saveStatus: { error: 'Offline' } })
  assert.match(failed, /role="alert">Offline/)
  assert.match(failed, /Download recovery copy.*Retry save.*Leave without saving/)
  assert.doesNotMatch(failed, /Manage save|Quit to main menu|Saved in this browser/)
  const demo = settings({ slot: null })
  assert.match(demo, /Restart demo.*Demo changes are temporary.*Quit to main menu/)
  assert.doesNotMatch(demo, /Saved in this browser|Manage save|Reset farm|Farm events/)
})
