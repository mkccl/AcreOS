import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { formatChallengeResultText } from '../src/game/challenges/challengeShare.ts'
import { dailyDate, dateLabel, findDaily } from '../src/game/challenges/daily.ts'
import { mergeRecords, parseRecords, recordRun } from '../src/game/challenges/records.ts'
import { measures, medals, scoreRun } from '../src/game/challenges/score.ts'
import { compilePlan } from '../src/game/planner.ts'
import { pythonRunner } from '../src/game/python.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { parseFarm } from '../src/lib/saves.ts'
import { dailySolutions } from './fixtures/daily-solutions.mjs'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
const daily = (n) =>
  findDaily('daily-' + new Date(Date.UTC(2027, 0, 1 + n)).toISOString().slice(0, 10))
const play = (challenge, language, code) =>
  scoreRun(challenge, compilePlan(runners, code, challenge.start(), { language }), code, language)

// DAYS=2000 pnpm exec node --test tests/daily.test.mjs checks years ahead.
const days = Number(process.env.DAYS ?? 120)
for (const language of ['python', 'typescript'])
  test(`every medal is reachable on ${days} days in ${language}`, () => {
    for (let n = 0; n < days; n++) {
      const challenge = daily(n)
      const where = `${challenge.id} ${challenge.title}: ${challenge.goal}`
      assert.equal(play(challenge, language, challenge.starter[language]).done, false, where)
      for (const [medal, code] of Object.entries(dailySolutions(challenge, language))) {
        const outcome = play(challenge, language, code)
        const limits = measures(challenge, language)
        assert.equal(outcome.medal, medal, where + JSON.stringify({ outcome, limits, code }))
        // Parking at the end is tidy, not a mistake.
        const parked = play(challenge, language, code + '\ntractor.park()')
        assert.equal(parked.medal, medal, where + JSON.stringify({ parked, limits }))
      }
    }
  })

test('daily challenges are valid, varied and change every day', () => {
  const goals = new Set()
  for (let n = 0; n < 1500; n++) {
    const challenge = daily(n)
    assert.notEqual(challenge.title, daily(n + 1).title)
    goals.add(challenge.title + challenge.goal + JSON.stringify(challenge.start().fields))
    const farm = challenge.start()
    assert.equal('daily-' + farm.seed, challenge.id)
    const progress = { farm, speed: 1, follow: true, code: '' }
    parseFarm(JSON.stringify({ name: 'Test', createdAt: 1, lastPlayedAt: 1, progress }))
    for (const language of ['python', 'typescript'])
      for (const { limits } of measures(challenge, language)) {
        const [gold, silver, bronze] = medals.map((medal) => limits[medal])
        assert.ok(0 < gold && gold <= silver && silver <= bronze, challenge.id)
      }
  }
  assert.ok(goals.size > 1450, String(goals.size))
})

test('a date always gives the same challenge', () => {
  const view = ({ start, check, ...rest }) => ({ ...rest, farm: start() })
  const first = structuredClone(view(daily(3)))
  for (let n = 0; n < 300; n++) daily(n) // pushes the first result out of the cache
  assert.deepEqual(view(daily(3)), first)
  // Fixed values catch an accidental change to days that players already finished.
  assert.deepEqual(
    [0, 1, 2, 3].map((n) => daily(n).goal),
    [
      'Store 4 wheat and 4 carrots in as few days as possible.',
      'Water the sunflowers so that no row is dry tonight.',
      'Store the ripe corn from rows 7–10 and sow soybeans there on day 1.',
      'Store 12 crates of soybeans. You don’t need every row.',
    ],
  )
})

test('only real dates from the first day on name a daily challenge', () => {
  assert.equal(dailyDate('daily-2027-01-01'), '2027-01-01')
  assert.equal(dailyDate('daily-2028-02-29'), '2028-02-29')
  for (const id of [
    '',
    'daily-',
    'daily-2027-02-29',
    'daily-2027-13-01',
    'daily-2026-12-31',
    'daily-2027-1-1',
    'daily-2027-01-01x',
    '2027-01-01',
    'first-furrows',
  ]) {
    assert.equal(dailyDate(id), '', id)
    assert.equal(findDaily(id), undefined, id)
  }
  assert.equal(dateLabel('2027-01-01'), '1 January 2027')
})

test('each day keeps its own personal best', () => {
  const run = (code) => ({ score: { days: 1, minutes: 100, fuel: 6, code }, code: 'x' })
  const monday = recordRun({}, daily(0), 'python', run(50)).records
  const both = recordRun(monday, daily(1), 'python', run(60)).records
  assert.deepEqual(Object.keys(both), ['daily-2027-01-01', 'daily-2027-01-02'])
  assert.deepEqual(mergeRecords({}, both, findDaily), both)
  assert.deepEqual(parseRecords(JSON.stringify(both)), both)
})

test('a shared result names the day', () => {
  const text = formatChallengeResultText(daily(0), 'python', {
    days: 3,
    minutes: 400,
    fuel: 16,
    code: 121,
  })
  assert.match(text, /^AcreOS · Daily 1 January 2027 · Mixed order \(Python\) — Gold medal/)
})
