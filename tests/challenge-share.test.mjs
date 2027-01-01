import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'

import {
  buildChallengeShareUrl,
  challengeShareBaseUrl,
  formatChallengeResultText,
} from '../src/game/challenges/challengeShare.ts'
import { challenges, findChallenge } from '../src/game/challenges/registry.ts'
import { scoreRun } from '../src/game/challenges/score.ts'
import { compilePlan } from '../src/game/planner.ts'
import { pythonRunner } from '../src/game/python.ts'
import { parseScriptShareHash } from '../src/game/scriptShare.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { solutions } from './fixtures/challenge-solutions.mjs'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

test('buildChallengeShareUrl targets /challenges?id=<id>#script=... with no score or medal in the URL', async () => {
  const challenge = findChallenge('first-furrows')
  const code = solutions['first-furrows'].gold.python

  const url = await buildChallengeShareUrl('https://acreos.hivedale.com', challenge.id, {
    code,
    language: 'python',
    name: challenge.title,
  })
  const parsed = new URL(url)
  assert.equal(parsed.origin, 'https://acreos.hivedale.com')
  assert.equal(parsed.pathname, '/challenges')
  assert.equal(parsed.searchParams.get('id'), 'first-furrows')
  assert.deepEqual(Array.from(parsed.searchParams.keys()), ['id'])
  assert.equal(parsed.searchParams.has('score'), false)
  assert.equal(parsed.searchParams.has('medal'), false)
  assert.ok(parsed.hash.startsWith('#script=1.'))

  const decoded = await parseScriptShareHash(parsed.hash)
  assert.deepEqual(decoded, {
    ok: true,
    script: {
      language: 'python',
      code,
      name: challenge.title,
    },
  })

  assert.equal(
    challengeShareBaseUrl('https://acreos.hivedale.com', 'crop-relay'),
    'https://acreos.hivedale.com/challenges?id=crop-relay',
  )
})

test('formatChallengeResultText summarizes medal, language, and challenge metrics with proper units', () => {
  const furrows = findChallenge('first-furrows')
  assert.equal(
    formatChallengeResultText(furrows, 'python', { days: 1, minutes: 108, fuel: 6, code: 42 }),
    'AcreOS · First furrows (Python) — Gold medal · 108 min · 6 L fuel · 42 tokens',
  )
  assert.equal(
    formatChallengeResultText(furrows, 'typescript', { days: 1, minutes: 300, fuel: 14, code: 260 }),
    'AcreOS · First furrows (TypeScript) — Completed · 300 min · 14 L fuel · 260 tokens',
  )

  const cornClock = findChallenge('corn-clock')
  assert.equal(
    formatChallengeResultText(cornClock, 'typescript', { days: 4, minutes: 600, fuel: 36, code: 180 }),
    'AcreOS · Corn against the clock (TypeScript) — Silver medal · 4 days · 36 L fuel · 180 tokens',
  )
  assert.equal(
    formatChallengeResultText(cornClock, 'python', { days: 1, minutes: 10, fuel: 0, code: 1 }),
    'AcreOS · Corn against the clock (Python) — Gold medal · 1 day · 0 L fuel · 1 token',
  )
})

test('shared challenge links drop forged scores/medals and recompute the real result when run through scoreRun', async () => {
  const challenge = findChallenge('first-furrows')

  // 1. Forged payload claiming gold medal and 1-minute score for an incomplete starter script.
  const forgedPayload = JSON.stringify({
    l: 'python',
    c: challenge.starter.python,
    n: 'Fake gold',
    medal: 'gold',
    score: { days: 1, minutes: 1, fuel: 0, code: 1 },
  })
  const forgedToken =
    '1.r.' +
    Buffer.from(forgedPayload, 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '')
  const forgedUrl = new URL(
    `https://acreos.hivedale.com/challenges?id=${challenge.id}&medal=gold&score=1#script=${forgedToken}&medal=gold`,
  )

  const decodedForged = await parseScriptShareHash(forgedUrl.hash)
  assert.equal(decodedForged?.ok, true)
  assert.equal('medal' in decodedForged.script, false)
  assert.equal('score' in decodedForged.script, false)

  const forgedSteps = compilePlan(runners, decodedForged.script.code, challenge.start(), {
    language: decodedForged.script.language,
  })
  const forgedOutcome = scoreRun(
    challenge,
    forgedSteps,
    decodedForged.script.code,
    decodedForged.script.language,
  )
  assert.equal(forgedOutcome.done, false)
  assert.equal(forgedOutcome.medal, undefined)
  assert.equal(forgedOutcome.score, undefined)

  // 2. Genuine TypeScript gold script round-trips through a share link and recomputes as Gold.
  const goldUrl = await buildChallengeShareUrl('https://acreos.hivedale.com', challenge.id, {
    code: solutions['first-furrows'].gold.typescript,
    language: 'typescript',
    name: challenge.title,
  })
  const decodedGold = await parseScriptShareHash(new URL(goldUrl).hash)
  assert.equal(decodedGold?.ok, true)

  const goldSteps = compilePlan(runners, decodedGold.script.code, challenge.start(), {
    language: decodedGold.script.language,
  })
  const goldOutcome = scoreRun(
    challenge,
    goldSteps,
    decodedGold.script.code,
    decodedGold.script.language,
  )
  assert.equal(goldOutcome.done, true)
  assert.equal(goldOutcome.medal, 'gold')
  assert.ok(goldOutcome.score)
  assert.match(
    formatChallengeResultText(challenge, 'typescript', goldOutcome.score),
    /^AcreOS · First furrows \(TypeScript\) — Gold medal · /,
  )
})

test('challenges route validateSearch strips forged query params and UI renders share controls and safe review', async () => {
  const vite = await createServer({
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    cacheDir: 'node_modules/.vite-test-challenge-share',
    optimizeDeps: { noDiscovery: true },
    resolve: { tsconfigPaths: true },
    server: { middlewareMode: true, hmr: false, ws: false },
  })
  try {
    const { Route } = await vite.ssrLoadModule('/src/routes/challenges.tsx')
    assert.deepEqual(
      Route.options.validateSearch({ id: 'first-furrows', medal: 'gold', score: '10' }),
      { id: 'first-furrows' },
    )
    assert.deepEqual(Route.options.validateSearch({ medal: 'gold' }), {})

    const { ScorePanel } = await vite.ssrLoadModule('/src/game/challenges/ScorePanel.tsx')
    const { ChallengeListSharedScriptDialog } = await vite.ssrLoadModule(
      '/src/game/SharedScriptDialog.tsx',
    )
    const furrows = findChallenge('first-furrows')

    const emptyHtml = renderToStaticMarkup(
      createElement(ScorePanel, { challenge: furrows, language: 'python' }),
    )
    assert.ok(!emptyHtml.includes('Copy result'))

    const bestHtml = renderToStaticMarkup(
      createElement(ScorePanel, {
        challenge: furrows,
        language: 'python',
        best: { score: { days: 1, minutes: 108, fuel: 6, code: 42 }, code: 'print(1)' },
      }),
    )
    assert.ok(bestHtml.includes('Share your best'))
    assert.ok(bestHtml.includes('Copy result'))
    assert.ok(bestHtml.includes('Copy link'))

    const finishedHtml = renderToStaticMarkup(
      createElement(ScorePanel, {
        challenge: furrows,
        language: 'python',
        finished: {
          score: { days: 1, minutes: 150, fuel: 8, code: 100 },
          code: 'print(2)',
          improved: false,
          saved: true,
        },
        best: { score: { days: 1, minutes: 108, fuel: 6, code: 42 }, code: 'print(1)' },
      }),
    )
    assert.ok(finishedHtml.includes('Share this run'))

    const listDialogHtml = renderToStaticMarkup(
      createElement(ChallengeListSharedScriptDialog, {
        incoming: {
          ok: true,
          script: {
            language: 'python',
            code: 'print("<script>alert(1)</script>")',
            name: 'Shared run',
          },
        },
        unknownId: 'missing-challenge',
        options: challenges,
        onOpenChallenge() {},
        onClose() {},
      }),
    )
    assert.ok(listDialogHtml.includes('Review shared challenge script'))
    assert.ok(listDialogHtml.includes('missing-challenge'))
    assert.ok(listDialogHtml.includes('compute its medal'))
    assert.ok(!listDialogHtml.includes('<script>alert(1)'))
    assert.ok(listDialogHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  } finally {
    await vite.close()
  }
})
