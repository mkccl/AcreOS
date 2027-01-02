import assert from 'node:assert/strict'
import { accessSync, constants } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { createServer } from 'vite'

import {
  DEFAULT_PREVIEW_IMAGE,
  MODELS_PREVIEW_IMAGE,
  SITE_ORIGIN,
  absoluteAssetUrl,
  canonicalUrl,
} from '../src/lib/seo.ts'

test('all public routes wire head() with canonical URL, description, Open Graph, Twitter cards, and live-domain preview images', async () => {
  const vite = await createServer({
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    cacheDir: 'node_modules/.vite-test-seo',
    // A local VITE_GAME_URL must not leak in, because SITE_ORIGIN here is the default.
    envPrefix: [],
    optimizeDeps: { noDiscovery: true },
    resolve: { tsconfigPaths: true },
    server: { middlewareMode: true, hmr: false, ws: false },
  })
  try {
    const routes = [
      { file: '/src/routes/index.tsx', path: '/', image: DEFAULT_PREVIEW_IMAGE },
      { file: '/src/routes/learn.tsx', path: '/learn', image: DEFAULT_PREVIEW_IMAGE },
      { file: '/src/routes/practice.tsx', path: '/practice', image: DEFAULT_PREVIEW_IMAGE },
      { file: '/src/routes/challenges.tsx', path: '/challenges', image: DEFAULT_PREVIEW_IMAGE },
      { file: '/src/routes/debug.tsx', path: '/debug', image: DEFAULT_PREVIEW_IMAGE },
      { file: '/src/routes/demo.tsx', path: '/demo', image: DEFAULT_PREVIEW_IMAGE },
      { file: '/src/routes/models.tsx', path: '/models', image: MODELS_PREVIEW_IMAGE },
    ]

    for (const entry of routes) {
      const mod = await vite.ssrLoadModule(entry.file)
      const head = mod.Route.options.head?.()
      assert.ok(head, `${entry.file} defines head()`)

      const meta: Array<Record<string, string | undefined>> = head.meta ?? []
      const links: Array<Record<string, string | undefined>> = head.links ?? []

      const canonical = links.find((link) => link.rel === 'canonical')
      assert.equal(canonical?.href, canonicalUrl(entry.path))

      const title = meta.find((m) => 'title' in m)?.title
      const description = meta.find((m) => m.name === 'description')?.content
      const ogUrl = meta.find((m) => m.property === 'og:url')?.content
      const ogImage = meta.find((m) => m.property === 'og:image')?.content
      const twitterCard = meta.find((m) => m.name === 'twitter:card')?.content
      const twitterImage = meta.find((m) => m.name === 'twitter:image')?.content

      assert.ok(title?.includes('AcreOS'), `${entry.path} title mentions AcreOS`)
      assert.ok(description && description.length >= 40, `${entry.path} has description`)
      assert.doesNotMatch(description, /\b(only|first|no other|unique)\b/i)
      assert.equal(ogUrl, canonicalUrl(entry.path))
      assert.equal(ogImage, absoluteAssetUrl(entry.image))
      assert.equal(twitterCard, 'summary_large_image')
      assert.equal(twitterImage, ogImage)
    }
  } finally {
    await vite.close()
  }
})

test('preview image assets exist under public/ and resolve to absolute URLs on the live domain', () => {
  for (const asset of [DEFAULT_PREVIEW_IMAGE, MODELS_PREVIEW_IMAGE]) {
    assert.ok(asset.startsWith('/'))
    accessSync(join(process.cwd(), 'public', asset.slice(1)), constants.R_OK)
    assert.equal(absoluteAssetUrl(asset), `${SITE_ORIGIN}${asset}`)
  }
})

test('VITE_GAME_URL overrides the game origin', async () => {
  const previous = process.env.VITE_GAME_URL
  process.env.VITE_GAME_URL = 'https://play.example.org/'
  const vite = await createServer({
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    cacheDir: 'node_modules/.vite-test-seo',
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, ws: false },
  })
  try {
    const seo = await vite.ssrLoadModule('/src/lib/seo.ts')
    assert.equal(seo.canonicalUrl('/demo'), 'https://play.example.org/demo')
  } finally {
    if (previous === undefined) delete process.env.VITE_GAME_URL
    else process.env.VITE_GAME_URL = previous
    await vite.close()
  }
})
