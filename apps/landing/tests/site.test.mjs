import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import { afterEach, test } from 'node:test'
import { build, createServer } from 'vite'

const previousURL = process.env.VITE_GAME_URL
afterEach(() => {
  if (previousURL === undefined) delete process.env.VITE_GAME_URL
  else process.env.VITE_GAME_URL = previousURL
})

const gamePaths = ['/', '/learn', '/demo', '/debug', '/models', '/practice', '/challenges']
const repository = 'https://github.com/mkccl/AcreOS/tree/main'

function checkLinks(html, origin) {
  const links = [...html.matchAll(/href="(https?:[^"]+)"/g)].map((match) => match[1])
  const expected = new Set(gamePaths.map((path) => origin + path))
  expected.add('https://cerebralvalley.ai/e/gemini-new-year-hackathon')
  expected.add(repository)
  assert.deepEqual(new Set(links), expected)
  const skills = html.match(/<section[^>]*id="challenges"[\s\S]*?<\/section>/)?.[0]
  assert.ok(skills)
  const cards = [...skills.matchAll(/<a href="([^"]+)"/g)].map((match) => match[1])
  assert.deepEqual(cards, [origin + '/practice', origin + '/challenges'])
  assert.equal(links.filter((url) => url === origin + '/practice').length, 2)
  const hero = html.match(/<section class="hero"[\s\S]*?<\/section>/)?.[0]
  const footer = html.match(/<footer>[\s\S]*?<\/footer>/)?.[0]
  assert.ok(hero?.includes(`href="${repository}"`), 'hero links to the source')
  assert.ok(footer?.includes(`href="${repository}"`), 'footer links to the source')
  const header = html.match(/<header[\s\S]*?<\/header>/)?.[0]
  assert.ok(header?.includes('href="/changelog"'), 'header links to the changelog')
  assert.ok(footer?.includes('href="/changelog"'), 'footer links to the changelog')
  assert.ok(html.includes('content="' + origin + '/og-preview.jpg"'))
}

test('the development page points to the local game', async (t) => {
  process.env.VITE_GAME_URL = ''
  const server = await createServer({
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true },
  })
  t.after(() => server.close())
  const html = await server.transformIndexHtml('/', await readFile('index.html', 'utf8'))
  checkLinks(html, 'http://localhost:3100')
})

test('the static build ships media, in-page destinations, and configurable game links', async () => {
  for (const url of ['', 'https://play.example.org/']) {
    process.env.VITE_GAME_URL = url
    const result = await build({ logLevel: 'silent', build: { write: false } })
    const html = result.output.find((file) => file.fileName === 'index.html').source
    checkLinks(html, url ? new URL(url).origin : 'https://play.acreos.hivedale.com')
    assert.doesNotMatch(html, /%VITE_/)
    // The opening frame must be discoverable before the playback script runs.
    const still = html.match(/<img\b[^>]*class="landscape"[^>]*>/)?.[0]
    assert.ok(still)
    assert.match(still, /\ssrc="\/hero\.webp"/)
    assert.match(still, /fetchpriority="high"/)
    assert.doesNotMatch(still, /loading="lazy"/)
    // Let the motion preference check run before the browser fetches video.
    const hero = html.match(/<video\b[^>]*id="hero-video"[^>]*>/)?.[0]
    assert.ok(hero)
    assert.match(hero, /data-src="\/hero\.mp4"/)
    assert.doesNotMatch(hero, /\s(?:src=|autoplay\b)/)
    for (const attr of ['loop', 'muted', 'playsinline']) assert.ok(hero.includes(attr))
    assert.match(html, /aria-controls="hero-video"/)
    assert.match(html, /href="\/trailer\.mp4"/)
    for (const [, id] of html.matchAll(/href="#([^"]+)"/g))
      assert.ok(html.includes('id="' + id + '"'))
    for (const [, path] of html.matchAll(
      /(?:src|poster|href)="(\/[^"]+\.(?:mp4|webp|svg|jpg))"/g,
    )) {
      await access('public' + path)
    }
  }
})
