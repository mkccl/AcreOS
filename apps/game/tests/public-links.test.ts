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
