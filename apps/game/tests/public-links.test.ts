import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

import { addresses, checkLive, checkedPages, readme } from '../scripts/check-live.ts'
import { DEFAULT_PREVIEW_IMAGE, MODELS_PREVIEW_IMAGE, SITE_ORIGIN } from '../src/lib/seo.ts'

const landing = 'https://acreos.hivedale.com'
const docs = new URL('../../../docs/', import.meta.url)

// Top-level paths of the game, such as /practice and /achievements.
const gameSections = new Set(
  readdirSync(new URL('../src/routes/', import.meta.url))
    .map((file) => file.split('.')[0])
    .filter((name) => name !== 'index' && !name.startsWith('_'))
    .map((name) => '/' + name),
)
for (const image of [DEFAULT_PREVIEW_IMAGE, MODELS_PREVIEW_IMAGE]) gameSections.add(image)

const misplaced = (markdown: string) =>
  addresses(markdown)
    .filter(
      ({ hostname, pathname }) =>
        hostname === new URL(landing).hostname && gameSections.has('/' + pathname.split('/')[1]),
    )
    .map(({ href }) => href)

test('the game origin is separate from the landing origin', () => {
  assert.notEqual(SITE_ORIGIN, landing)
})

test('README and docs link game pages on the game host', () => {
  assert.deepEqual(misplaced(readme()), [], 'README.md')
  assert.ok(addresses(readme()).some((link) => link.origin === SITE_ORIGIN))
  for (const file of readdirSync(docs, { recursive: true, encoding: 'utf8' }))
    if (file.endsWith('.md'))
      assert.deepEqual(misplaced(readFileSync(new URL(file, docs), 'utf8')), [], file)

  assert.deepEqual(
    misplaced(
      `[a](${landing}/) [b](${landing}/changelog) [c](${landing}/practice) <${landing}/achievements/furrow>`,
    ),
    [landing + '/practice', landing + '/achievements/furrow'],
  )
})

// A stand-in deployment whose pages advertise `advertised` as their origin.
const deployment =
  (advertised: string, imageType = 'image/jpeg') =>
  async (url: string) => {
    const { pathname } = new URL(url)
    if (pathname.endsWith('.jpg'))
      return new Response('', { headers: { 'content-type': imageType } })
    if (!checkedPages.includes(pathname)) return new Response('', { status: 404 })
    const page = advertised + pathname
    return new Response(
      `<link rel="canonical" href="${page}"/><meta property="og:url" content="${page}"/>` +
        `<meta property="og:image" content="${advertised}/og-preview.jpg"/>`,
      { headers: { 'content-type': 'text/html' } },
    )
  }

test('the live check accepts previews on the game host and rejects others', async () => {
  const markdown = `[Play](${SITE_ORIGIN}/) [Demo](${SITE_ORIGIN}/demo) [News](${landing}/changelog)`
  assert.ok(checkedPages.some((path) => path.startsWith('/achievements/')))
  assert.deepEqual(await checkLive({ markdown, load: deployment(SITE_ORIGIN) }), [])

  const local = 'http://localhost:4173'
  assert.deepEqual(await checkLive({ origin: local, markdown, load: deployment(local) }), [])

  const wrongHost = await checkLive({ markdown, load: deployment(landing) })
  assert.equal(wrongHost.length, checkedPages.length * 3)
  assert.match(wrongHost[0], /canonical: https:\/\/acreos\.hivedale\.com\/ is not on/)

  const noImage = await checkLive({ markdown, load: deployment(SITE_ORIGIN, 'text/html') })
  assert.equal(noImage.length, checkedPages.length)

  const broken = await checkLive({
    markdown: `[Gone](${SITE_ORIGIN}/gone)`,
    load: deployment(SITE_ORIGIN),
  })
  assert.deepEqual(broken, [`README link: ${SITE_ORIGIN}/gone returned 404`])
})

test('the optional Gemini check requires configured guest access on the game deployment', async () => {
  const origin = 'https://staging.example'
  const coachUrl = origin + '/api/coach?scenario=debug'
  const check = async (response: Response, target = origin) => {
    const game = deployment(target)
    let calls = 0
    const problems = await checkLive({
      origin: target,
      markdown: SITE_ORIGIN + '/',
      requireGemini: true,
      load: async (url, init) => {
        if (url !== target + '/api/coach?scenario=debug') return game(url)
        calls++
        const headers = new Headers(init?.headers)
        assert.equal(headers.get('X-AcreOS'), '1')
        assert.equal(headers.get('Origin'), target)
        assert.equal(headers.get('Sec-Fetch-Site'), 'same-origin')
        return response
      },
    })
    assert.equal(calls, 1)
    return problems
  }

  const google = { clientId: 'test-client' }
  const guest = { left: 6 }
  const secure = '__Host-acreos=test; Secure; HttpOnly; SameSite=Lax; Path=/'
  const local = 'acreos=test; HttpOnly; SameSite=Lax; Path=/'
  const json = (body: unknown, cookie = secure) =>
    Response.json(body, { headers: { 'set-cookie': cookie } })
  assert.deepEqual(await check(json({ google, guest })), [])
  assert.deepEqual(await check(json({ google, guest }, local), 'http://localhost:4173'), [])
  const missingLocal = await check(Response.json({ google, guest }), 'http://localhost:4173')
  assert.match(missingLocal[0], /Set-Cookie/)
  for (const [response, reason] of [
    [Response.json({ google, guest }), /Set-Cookie/],
    [json({ google, guest }, local), /__Host-acreos/],
    [json({ google, guest }, secure.replace('; Secure', '')), /Secure/],
    [json(null), /disabled or unconfigured/],
    [Response.json(null, { status: 503 }), /returned 503/],
    [new Response('<html>', { headers: { 'set-cookie': secure } }), /invalid JSON/],
    [json({ guest }), /google\.clientId/],
    [json({ google: { clientId: '  ' }, guest }), /google\.clientId/],
    [json({ google }), /guest\.left/],
    [json({ google, guest: { left: '6' } }), /guest\.left/],
    [json({ google, guest: { left: 0 } }), /guest\.left/],
    [json({ google, guest: { left: -1 } }), /guest\.left/],
  ] as const) {
    const problems = await check(response)
    assert.equal(problems.length, 1)
    assert.ok(problems[0].includes(coachUrl))
    assert.match(problems[0], reason)
  }
})

test('landing checks require both pages to return 200 on the landing origin', async () => {
  const landingOrigin = 'https://landing.example'
  const markdown = SITE_ORIGIN + '/'
  const game = deployment(SITE_ORIGIN)
  const pages = [landingOrigin + '/', landingOrigin + '/changelog']
  const visits: string[] = []
  const load = async (url: string) => {
    if (new URL(url).origin !== landingOrigin) return game(url)
    visits.push(url)
    return new Response('OK')
  }
  assert.deepEqual(await checkLive({ markdown, load }), [])
  assert.deepEqual(visits, [])
  assert.deepEqual(await checkLive({ markdown, load, landingOrigin: landingOrigin + '/' }), [])
  assert.deepEqual(visits, pages)

  const problems = await checkLive({
    markdown,
    landingOrigin,
    load: async (url) => {
      if (url === pages[0]) return new Response('', { status: 404 })
      if (url === pages[1])
        return Object.defineProperty(new Response('OK'), 'url', { value: SITE_ORIGIN + '/' })
      return game(url)
    },
  })
  assert.deepEqual(problems, [
    `Landing: ${pages[0]} returned 404`,
    `Landing: ${pages[1]} redirects to ${SITE_ORIGIN}/`,
  ])
})
