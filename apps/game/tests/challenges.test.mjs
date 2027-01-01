import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { codeSize } from '../src/game/challenges/codeSize.ts'
import { mergeRecords, parseRecords, recordRun } from '../src/game/challenges/records.ts'
import { challenges, findChallenge } from '../src/game/challenges/registry.ts'
import {
  compareScores,
  measures,
  medals,
  scoreChanges,
  scoreRun,
} from '../src/game/challenges/score.ts'
import { compilePlan } from '../src/game/planner.ts'
import { pythonRunner } from '../src/game/python.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { parseFarm } from '../src/lib/saves.ts'
import { solutions } from './fixtures/challenge-solutions.mjs'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
const languages = ['python', 'typescript']

function play(challenge, language, code) {
  const farm = challenge.start()
  const steps = compilePlan(runners, code, farm, { language })
  assert.deepEqual(farm, challenge.start(), 'a run must not change the fixed farm')
  return scoreRun(challenge, steps, code, language)
}

test('challenges have unique ids, valid farms and limits that tighten towards gold', () => {
  assert.ok(challenges.length >= 5)
  assert.equal(new Set(challenges.map((c) => c.id)).size, challenges.length)
  assert.deepEqual(Object.keys(solutions), challenges.map((c) => c.id))
  for (const challenge of challenges) {
    const farm = challenge.start()
    const progress = { farm, speed: 1, follow: true, code: '' }
    parseFarm(JSON.stringify({ name: 'Test', createdAt: 1, lastPlayedAt: 1, progress }))
    for (const language of languages)
      for (const { limits } of measures(challenge, language))
        assert.ok(limits.gold <= limits.silver && limits.silver <= limits.bronze, challenge.id)
  }
})

for (const challenge of challenges) {
  for (const language of languages) {
    test(`${challenge.title} · every medal is reachable in ${language}`, () => {
      assert.equal(play(challenge, language, challenge.starter[language]).done, false)
      const scores = medals.map((medal) => {
        const code = solutions[challenge.id][medal][language]
        const outcome = play(challenge, language, code)
        assert.equal(outcome.medal, medal, JSON.stringify(outcome))
        assert.deepEqual(play(challenge, language, code), outcome, 'scores must be repeatable')
        return outcome.score
      })
      const order = (a, b) => compareScores(challenge, language, a, b)
      assert.deepEqual(scores.toReversed().sort(order), scores)
    })
  }
}

test('the score adds up shifts and fuel across nights and refuels', () => {
  const challenge = findChallenge('corn-clock')
  const { score } = play(challenge, 'python', solutions['corn-clock'].silver.python)
  assert.deepEqual(score, { ...score, days: 4, minutes: 3 * (8 + 6 * 36) + 2 * 12, fuel: 36 })
  // Refilling a nearly empty tank mid-shift costs minutes, never negative fuel.
  const low = challenge.start()
  low.fields[0].fuel = 3
  const done = {
    ...challenge,
    start: () => low,
    check: () => ({ done: true, progress: '', feedback: '' }),
  }
  const code = `tractor.drive_to_field()
for way in [Direction.Right] * 5 + [Direction.Left] * 5 + [Direction.Right] * 5:
    tractor.move(way)`
  const steps = compilePlan(runners, code, low, { language: 'python' })
  const refueled = scoreRun(done, steps, code, 'python').score
  assert.deepEqual([refueled.minutes, refueled.fuel], [8 + 3 * 36 + 12, 6])
})

test('buying equipment or skipping the day never earns a medal', () => {
  const challenge = findChallenge('first-furrows')
  const gold = solutions['first-furrows'].gold.python
  assert.equal(play(challenge, 'python', 'farm.buy(Gear.Turbo)\n' + gold).done, false)
  assert.equal(play(challenge, 'python', gold + '\nfarm.wait()').done, false)
})

test('code size ignores comments, spacing and name length but not hidden code', () => {
  assert.equal(codeSize('a = b + 1', 'python'), 5)
  assert.equal(codeSize('# note\nfirst_row  =  other_row+1 # why\n', 'python'), 5)
  assert.equal(codeSize('/* a\n b */ const row: number = 1 // c', 'typescript'), 6)
  assert.equal(codeSize('"# not a comment"', 'python'), 6)
  assert.equal(codeSize('`// ${a /* x */}`', 'typescript'), 8)
  assert.ok(codeSize(`exec("${'61'.repeat(100)}")`, 'python') >= 15)
})

test('personal bests are kept per challenge and language and only improve', () => {
  const challenge = findChallenge('first-furrows')
  const run = (minutes, code = 40) => ({ score: { days: 1, minutes, fuel: 6, code }, code: 'x' })
  const first = recordRun({}, challenge, 'python', run(150))
  assert.deepEqual([first.improved, first.previous], [true, undefined])
  const worse = recordRun(first.records, challenge, 'python', run(151))
  assert.equal(worse.improved, false)
  assert.equal(worse.records, first.records)
  const better = recordRun(first.records, challenge, 'python', run(116, 50))
  assert.deepEqual(better.previous, run(150))
  assert.deepEqual(
    scoreChanges(challenge, 'python', run(116, 50).score, run(150).score).map((c) => c.text),
    ['−34 min', '+10 tokens'],
  )
  const relay = { days: 5, minutes: 860, fuel: 42, code: 150 }
  assert.deepEqual(
    scoreChanges(findChallenge('crop-relay'), 'python', { ...relay, days: 4 }, relay),
    [{ better: true, text: '−1 day' }],
  )
  const both = recordRun(better.records, challenge, 'typescript', run(200)).records
  assert.deepEqual(both['first-furrows'], { python: run(116, 50), typescript: run(200) })
  // A medal outranks a faster run that misses one of its limits.
  assert.equal(recordRun(both, challenge, 'python', run(110, 500)).improved, false)
  assert.deepEqual(mergeRecords(first.records, both, findChallenge), both)
  assert.deepEqual(mergeRecords(both, first.records, findChallenge), both)
  assert.deepEqual(parseRecords(JSON.stringify(both)), both)
})

test('damaged records are dropped without losing valid ones', () => {
  const best = { score: { days: 1, minutes: 116, fuel: 6, code: 40 }, code: 'x' }
  for (const raw of [null, '', '{', 'null', '[]', '3']) assert.deepEqual(parseRecords(raw), {})
  const raw = {
    a: { python: best, ruby: best },
    b: { python: { ...best, score: { ...best.score, fuel: null } } },
    c: null,
    d: { typescript: { score: best.score } },
  }
  assert.deepEqual(parseRecords(JSON.stringify(raw)), { a: { python: best } })
})
