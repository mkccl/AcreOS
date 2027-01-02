import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { guest } from '../src/lib/account.ts'

const vite = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)),
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  optimizeDeps: { noDiscovery: true },
  resolve: { tsconfigPaths: true },
  server: { middlewareMode: true, ws: false, watch: null },
})
after(() => vite.close())
const { NewGameOptions } = await vite.ssrLoadModule('/src/components/start-menu/account.tsx')

const google = { clientId: 'test', nonce: 'test' }
function options({ account = { player: null, google }, failed = false, canCreate = true } = {}) {
  return renderToStaticMarkup(
    createElement(NewGameOptions, { auth: { account, failed }, canCreate }),
  )
}

test('New Game explains the difference between signing in and playing offline', () => {
  const html = options()
  assert.match(html, /Sign in to save across devices/)
  assert.match(html, /Play offline.*saved only in this browser/)
  assert.doesNotMatch(html, /disabled/)
})

test('offline play remains available when Google is disabled or sign-in fails', () => {
  const local = options({ account: guest })
  assert.doesNotMatch(local, /Sign in|Loading Google|disabled/)
  assert.match(local, /Play offline/)
  const failed = options({ account: guest, failed: true })
  assert.match(failed, /Retry sign-in.*Play offline/)
  assert.doesNotMatch(failed, /disabled/)
})

test('blocked browser storage disables only offline creation', () => {
  const html = options({ canCreate: false })
  assert.match(html, /Sign in to save across devices/)
  assert.match(html, /<button[^>]*disabled[^>]*>.*Play offline.*Browser storage is unavailable/)
})
