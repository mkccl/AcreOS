import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

import { initial, newGame, MAX_CODE, MAX_NAME, MAX_PROGRAMS, type Program } from '../src/game/farm.ts'
import {
  addSharedScriptToSave,
  buildScriptShareUrl,
  checkSharedScriptSyntax,
  clearReviewedDemoScript,
  clearScriptShareHash,
  DAMAGED_SHARE_LINK_ERROR,
  decodeScriptShareToken,
  EMPTY_SHARE_ERROR,
  encodeScriptShareToken,
  extractScriptShareToken,
  hasScriptShareHash,
  MAX_SHARE_DECOMPRESSED_BYTES,
  MAX_SHARE_ENCODED_CHARS,
  parseScriptShareHash,
  peekReviewedDemoScript,
  SCRIPT_SHARE_PARAM,
  stageReviewedDemoScript,
  suggestSharedScriptName,
  TOO_LONG_SHARE_ERROR,
  TOO_LONG_SHARE_LINK_ERROR,
  UNSUPPORTED_SHARE_ERROR,
} from '../src/game/scriptShare.ts'
import { FarmStore } from '../src/lib/farmStore.ts'
import { readFarm, writeFarm, type Farm } from '../src/lib/saves.ts'

const slots = ['sprout', 'carrot', 'wheat']

const storage = new Map<string, string>()

beforeEach(() => {
  storage.clear()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  })
})

function toBase64Url(bytes: Uint8Array): string {
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += 0x2000) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 0x2000)))
  }
  return btoa(chunks.join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new CompressionStream('deflate-raw')
  const writer = stream.writable.getWriter()
  const reader = stream.readable.getReader()
  const writePromise = (async () => {
    await writer.write(bytes as BufferSource)
    await writer.close()
  })()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    chunks.push(value)
    total += value.byteLength
  }
  await writePromise
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

test('buildScriptShareUrl keeps script in the URL fragment after # and round-trips Python and TypeScript', async () => {
  const pyCode = [
    '# Cultivate every row',
    'tractor.drive_to_field()',
    'for row in field.rows:',
    '    tractor.move(row)',
    '    for d in tractor.route:',
    '        tractor.move(d)',
    '        tractor.work(row)',
  ].join('\n')

  const url = await buildScriptShareUrl('https://acreos.hivedale.com/practice', {
    code: pyCode,
    language: 'python',
    name: 'Wheat morning',
  })

  const parsedUrl = new URL(url)
  assert.equal(parsedUrl.origin, 'https://acreos.hivedale.com')
  assert.equal(parsedUrl.pathname, '/practice')
  assert.equal(parsedUrl.search, '')
  assert.ok(parsedUrl.hash.startsWith(`#${SCRIPT_SHARE_PARAM}=1.`))
  assert.equal(hasScriptShareHash(parsedUrl.hash), true)

  const decoded = await parseScriptShareHash(parsedUrl.hash)
  assert.deepEqual(decoded, {
    ok: true,
    script: {
      language: 'python',
      code: pyCode,
      name: 'Wheat morning',
    },
  })

  const tsCode = 'const rows = field.rows;\r\nconsole.log("🌾", rows.length);\r\n'
  const tsUrl = await buildScriptShareUrl('https://acreos.hivedale.com/#old-anchor', {
    code: tsCode,
    language: 'typescript',
  })
  const tsParsedUrl = new URL(tsUrl)
  assert.equal(tsParsedUrl.pathname, '/')
  const tsDecoded = await parseScriptShareHash(tsParsedUrl.hash)
  assert.deepEqual(tsDecoded, {
    ok: true,
    script: {
      language: 'typescript',
      code: 'const rows = field.rows;\nconsole.log("🌾", rows.length);\n',
    },
  })
})

test('script share links support scripts up to the exact 12,000-character limit (compressed and raw)', async () => {
  // Realistic 12,000-char Python script compresses nicely.
  const line = 'print(farm.day) # row check\n'
  const maxScript = (line.repeat(Math.ceil(MAX_CODE / line.length))).slice(0, MAX_CODE)
  assert.equal(maxScript.length, MAX_CODE)

  const compressedToken = await encodeScriptShareToken({
    code: maxScript,
    language: 'python',
    name: 'Full 12k routine',
  })
  assert.ok(compressedToken.startsWith('1.z.'))
  assert.ok(compressedToken.length < 1500, 'repetitive 12k script compresses well')
  const fromCompressed = await decodeScriptShareToken(compressedToken)
  assert.equal(fromCompressed.ok, true)
  if (fromCompressed.ok) {
    assert.equal(fromCompressed.script.code.length, MAX_CODE)
    assert.equal(fromCompressed.script.code, maxScript)
    assert.equal(fromCompressed.script.name, 'Full 12k routine')
  }

  // Raw mode also handles the exact 12,000-char limit (including multi-byte UTF-8).
  const unicodeMax = ('# 🌾'.repeat(Math.ceil(MAX_CODE / 4))).slice(0, MAX_CODE)
  assert.equal(unicodeMax.length, MAX_CODE)
  const rawToken = await encodeScriptShareToken(
    { code: unicodeMax, language: 'python' },
    { compress: false },
  )
  assert.ok(rawToken.startsWith('1.r.'))
  const fromRaw = await decodeScriptShareToken(rawToken)
  assert.equal(fromRaw.ok, true)
  if (fromRaw.ok) {
    assert.equal(fromRaw.script.code, unicodeMax)
  }

  // Exceeding 12,000 characters is rejected on encode.
  await assert.rejects(
    encodeScriptShareToken({ code: '#' + 'a'.repeat(MAX_CODE), language: 'python' }),
    new RegExp(TOO_LONG_SHARE_ERROR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
  )
  await assert.rejects(
    encodeScriptShareToken({ code: '   \n\t  ', language: 'python' }),
    new RegExp(EMPTY_SHARE_ERROR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
  )
  await assert.rejects(
    encodeScriptShareToken({ code: 'print(1)\0', language: 'python' }),
    new RegExp(UNSUPPORTED_SHARE_ERROR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
  )
})

test('damaged, truncated, oversized, and zip-bomb links return clear errors without throwing', async () => {
  // Non-script hashes are ignored.
  assert.equal(await parseScriptShareHash(''), null)
  assert.equal(await parseScriptShareHash('#'), null)
  assert.equal(await parseScriptShareHash('#first-delivery'), null)
  assert.equal(hasScriptShareHash('#first-delivery'), false)
  assert.equal(extractScriptShareToken('#first-delivery'), null)

  // Empty, truncated, wrong version, bad base64url, corrupt deflate, invalid JSON/language/code.
  const validToken = await encodeScriptShareToken({
    code: 'for row in field.rows:\n    print(row)\n'.repeat(10),
    language: 'python',
  })
  const damagedCases = [
    '#script=',
    '#script',
    `#script=${validToken.slice(0, -10)}`,
    '#script=2.r.e30',
    '#script=1.x.e30',
    '#script=1.r.not+valid/base64!',
    '#script=1.z.AAAA',
    `#script=1.r.${toBase64Url(new TextEncoder().encode('{bad json'))}`,
    `#script=1.r.${toBase64Url(new TextEncoder().encode('[]'))}`,
    `#script=1.r.${toBase64Url(new TextEncoder().encode(JSON.stringify({ l: 'ruby', c: 'puts 1' })))}`,
    `#script=1.r.${toBase64Url(new TextEncoder().encode(JSON.stringify({ l: 'python', c: '   ' })))}`,
    `#script=1.r.${toBase64Url(new TextEncoder().encode(JSON.stringify({ l: 'python', c: 'print(1)\0' })))}`,
  ]
  for (const hash of damagedCases) {
    const res = await parseScriptShareHash(hash)
    assert.deepEqual(
      res,
      { ok: false, kind: 'damaged', message: DAMAGED_SHARE_LINK_ERROR },
      `expected damaged for ${hash.slice(0, 40)}`,
    )
  }

  // Token exceeding MAX_SHARE_ENCODED_CHARS is rejected immediately as too long.
  const oversizedToken = `1.r.${'A'.repeat(MAX_SHARE_ENCODED_CHARS + 10)}`
  assert.deepEqual(await decodeScriptShareToken(oversizedToken), {
    ok: false,
    kind: 'too-long',
    message: TOO_LONG_SHARE_LINK_ERROR,
  })

  // Payload decoding to > MAX_CODE characters is rejected as too long.
  const overLimitPayload = new TextEncoder().encode(
    JSON.stringify({ l: 'python', c: '#' + 'a'.repeat(MAX_CODE) }),
  )
  const overLimitToken = `1.z.${toBase64Url(await deflateRaw(overLimitPayload))}`
  assert.deepEqual(await decodeScriptShareToken(overLimitToken), {
    ok: false,
    kind: 'too-long',
    message: TOO_LONG_SHARE_LINK_ERROR,
  })

  // Decompression bomb (> MAX_SHARE_DECOMPRESSED_BYTES) is stopped early and reported as too long.
  const bombBytes = new Uint8Array(MAX_SHARE_DECOMPRESSED_BYTES + 20_000)
  bombBytes.fill(0x61) // compresses to a few hundred bytes
  const bombToken = `1.z.${toBase64Url(await deflateRaw(bombBytes))}`
  assert.ok(bombToken.length < 2000)
  assert.deepEqual(await decodeScriptShareToken(bombToken), {
    ok: false,
    kind: 'too-long',
    message: TOO_LONG_SHARE_LINK_ERROR,
  })
})

test('untrusted names are sanitized and clearScriptShareHash preserves other hash params', async () => {
  const token = await encodeScriptShareToken({
    code: 'print(farm.day)',
    language: 'python',
    name: '\x00<script>\t\n  alert(1)  ' + 'x'.repeat(MAX_NAME),
  })
  const decoded = await decodeScriptShareToken(token)
  assert.equal(decoded.ok, true)
  if (decoded.ok) {
    assert.ok(decoded.script.name)
    assert.ok(decoded.script.name.length <= MAX_NAME)
    assert.doesNotMatch(decoded.script.name, /[\u0000-\u001F\u007F]/)
  }

  assert.equal(clearScriptShareHash(`#script=${token}`), '')
  assert.equal(clearScriptShareHash(`#foo=1&script=${token}&bar=2`), '#foo=1&bar=2')
  assert.equal(clearScriptShareHash('#first-delivery'), '#first-delivery')

  const existing: Program[] = [
    { name: 'Shared script', fields: [], code: 'print(1)', language: 'python' },
  ]
  assert.equal(suggestSharedScriptName(existing, {}), 'Shared script copy')
  assert.equal(suggestSharedScriptName(existing, { name: 'Harvest' }), 'Harvest')
})

test('addSharedScriptToSave adds an unassigned script without altering drafts, schedules, or other slots', () => {
  const [slotA, slotB] = slots
  const farmA: Farm = {
    name: 'Clover',
    createdAt: 100,
    lastPlayedAt: 200,
    progress: {
      farm: initial(),
      fieldId: 0,
      language: 'python',
      code: '# my active draft',
      backup: '# previous draft',
      otherDrafts: { typescript: { code: '// ts draft' } },
      programs: [
        { name: 'Existing daily', fields: [0], code: 'print(farm.day)', language: 'python' },
      ],
      speed: 5,
      follow: true,
    },
  }
  const farmB: Farm = { name: 'Untouched', createdAt: 300, lastPlayedAt: 400 }
  writeFarm(slotA, null, farmA)
  writeFarm(slotB, null, farmB)

  const added = addSharedScriptToSave(
    farmA,
    { language: 'typescript', code: 'console.log(farm.day);' },
    'Friend routine',
  )
  writeFarm(slotA, farmA, added.save)

  const savedA = readFarm(slotA)!
  assert.equal(savedA.progress!.code, '# my active draft')
  assert.equal(savedA.progress!.backup, '# previous draft')
  assert.deepEqual(savedA.progress!.otherDrafts, { typescript: { code: '// ts draft' } })
  assert.deepEqual(savedA.progress!.programs, [
    { name: 'Existing daily', fields: [0], code: 'print(farm.day)', language: 'python' },
    {
      name: 'Friend routine',
      fields: [],
      code: 'console.log(farm.day);',
      language: 'typescript',
    },
  ])
  assert.deepEqual(readFarm(slotB), farmB)

  // Also works on a brand-new save that has no progress yet.
  const addedB = addSharedScriptToSave(
    farmB,
    { language: 'python', code: 'print(1)' },
    'Starter share',
  )
  writeFarm(slotB, farmB, addedB.save)
  const savedB = readFarm(slotB)!
  assert.equal(savedB.progress!.programs!.length, 2)
  assert.deepEqual(savedB.progress!.programs![1].machines, ['tractor-1'])
  assert.ok(savedB.progress!.code.includes(savedB.progress!.programs![1].scriptId!))
  assert.deepEqual(savedB.progress!.programs![0].fields, [])

  // Syntax check reports issues non-fatally for review UI.
  assert.equal(checkSharedScriptSyntax({ code: 'print(farm.day)', language: 'python' }), null)
  assert.match(
    checkSharedScriptSyntax({ code: 'import os\nprint(1)', language: 'python' }) ?? '',
    /Imports and system access/,
  )
  assert.match(
    checkSharedScriptSyntax({ code: 'for (', language: 'typescript' }) ?? '',
    /TypeScript syntax/,
  )
})

test('demo script handoff stages and clears cleanly by id without breaking StrictMode peeks', () => {
  assert.equal(peekReviewedDemoScript(), null)
  const id = stageReviewedDemoScript({ language: 'typescript', code: 'console.log(1);' })
  assert.equal(peekReviewedDemoScript()?.id, id)
  // Second peek (like React StrictMode double-init) returns the same script.
  assert.equal(peekReviewedDemoScript()?.script.code, 'console.log(1);')
  clearReviewedDemoScript(id)
  assert.equal(peekReviewedDemoScript(), null)
})

test('review screens render untrusted script text safely as escaped plain text without HTML injection', async () => {
  const vite = await createServer({
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    cacheDir: 'node_modules/.vite-test-share',
    optimizeDeps: { noDiscovery: true },
    resolve: { tsconfigPaths: true },
    server: { middlewareMode: true, hmr: false, ws: false },
  })
  try {
    const { GameSharedScriptDialog, PracticeSharedScriptDialog, TitleSharedScriptDialog } =
      await vite.ssrLoadModule('/src/game/SharedScriptDialog.tsx')

    const malicious = 'print("<img src=x onerror=alert(1)>")'
    const shared = {
      ok: true as const,
      script: {
        language: 'python' as const,
        code: malicious,
        name: '<svg onload=alert(1)>',
      },
    }

    const gameHtml = renderToStaticMarkup(
      createElement(GameSharedScriptDialog, {
        incoming: shared,
        programs: [],
        busy: false,
        onSaveProgram() {},
        onLoadEditor() {},
        onClose() {},
      }),
    )
    assert.ok(gameHtml.includes('Review shared script'))
    assert.ok(gameHtml.includes('Add to saved scripts'))
    assert.ok(gameHtml.includes('Load into editor'))
    assert.ok(gameHtml.includes('Nothing runs automatically'))
    assert.ok(!gameHtml.includes('<img src=x'))
    assert.ok(!gameHtml.includes('<svg onload='))
    assert.ok(gameHtml.includes('&lt;img src=x onerror=alert(1)&gt;'))

    const practiceHtml = renderToStaticMarkup(
      createElement(PracticeSharedScriptDialog, {
        incoming: shared,
        lessonTitle: 'Finish row 1',
        busy: false,
        onLoadEditor() {},
        onClose() {},
      }),
    )
    assert.ok(practiceHtml.includes('Review shared script'))
    assert.ok(practiceHtml.includes('Finish row 1'))
    assert.ok(!practiceHtml.includes('<img src=x'))

    const titleHtml = renderToStaticMarkup(
      createElement(TitleSharedScriptDialog, {
        incoming: shared,
        store: new FarmStore(),
        saves: [
          {
            slot: 'sprout',
            farm: {
              name: 'Clover',
              createdAt: 1,
              lastPlayedAt: 2,
              progress: {
                farm: initial(),
                language: 'python',
                code: 'print(1)',
                programs: Array.from({ length: MAX_PROGRAMS }, (_, i) => ({
                  name: `S${i}`,
                  fields: [],
                  code: 'print(1)',
                  language: 'python',
                })),
                speed: 5,
                follow: true,
              },
            },
          },
        ],
        onSaved() {},
        onOpenFarm() {},
        onTryDemo() {},
        onClose() {},
      }),
    )
    for (const screen of [gameHtml, practiceHtml, titleHtml]) {
      assert.match(screen, /<main [^>]*aria-labelledby=/)
      assert.match(screen, /Back<\/button>/)
      assert.doesNotMatch(screen, /<dialog|role="(?:alert)?dialog"/)
    }
    assert.ok(titleHtml.includes('Review shared script'))
    assert.ok(titleHtml.includes('Open in demo editor'))
    assert.ok(titleHtml.includes('Script library is full'))
    assert.ok(!titleHtml.includes('<img src=x'))

    const errorHtml = renderToStaticMarkup(
      createElement(GameSharedScriptDialog, {
        incoming: { ok: false, kind: 'damaged', message: DAMAGED_SHARE_LINK_ERROR },
        programs: [],
        busy: false,
        onSaveProgram() {},
        onLoadEditor() {},
        onClose() {},
      }),
    )
    assert.ok(errorHtml.includes('Script link could not be opened'))
    assert.ok(errorHtml.includes(DAMAGED_SHARE_LINK_ERROR))
  } finally {
    await vite.close()
  }
})

test('a shared script added to an unplayed farm keeps its seed', () => {
  const save: Farm = { name: 'Seeded', createdAt: 100, lastPlayedAt: 100, seed: 'CLOVER' }
  const shared = { language: 'python', code: 'print(farm.day)' } as const
  const added = addSharedScriptToSave(save, shared, 'Friend routine').save
  assert.deepEqual(added.progress!.farm, newGame('CLOVER'))
})
