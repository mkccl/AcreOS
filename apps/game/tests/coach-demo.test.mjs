import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { coachDemoProgress, harvestExample, starters } from '../src/game/coachDemo.ts'
import { coachReport, reportLimit } from '../src/game/coachReport.ts'
import { getAdvice } from '../src/game/gemini.server.ts'
import { localLesson, scriptChange } from '../src/game/lesson.ts'
import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import { pythonRunner } from '../src/game/python.ts'
import { loadTypeScript } from '../src/game/typescript.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

function run(farm, language, code) {
  const steps = compilePlan(runners, code, farm, {
    language,
    fieldId: 0,
    programs: [],
    fromGarage: true,
  })
  const clips = timeline(farm, steps)
  assert.ok(steps.every((step) => !step.error))
  const rows = new Set(steps.filter((s) => s.kind === 'work').flatMap((s) => s.worked))
  return {
    farm: clips.at(-1).step.state,
    duration: clips.at(-1).end,
    rows: [...rows].map((n) => n + 1),
  }
}

for (const language of ['python', 'typescript']) {
  test(
    language +
      ' replays a saved diagnosis only for the matching half-harvest and finishes in place',
    () => {
      const start = coachDemoProgress()
      const source = starters[language]
      assert.equal(harvestExample(start.farm, language, source), undefined)
      const first = run(start.farm, language, source)
      assert.deepEqual(start, coachDemoProgress(), 'a replay starts with an untouched farm')
      assert.deepEqual(first.rows, [1, 3, 5])
      assert.equal(first.farm.stock.wheat, 3)
      const example = harvestExample(first.farm, language, source)
      assert.equal(harvestExample(first.farm, language, source + ' '), undefined)
      assert.equal(
        harvestExample(
          first.farm,
          language,
          starters[language === 'python' ? 'typescript' : 'python'],
        ),
        undefined,
      )
      const local = localLesson(first.farm, 0, language, source, '')
      for (const lesson of [example, local]) {
        assert.deepEqual(lesson.rows, [2, 4, 6])
        assert.match(
          source.split('\n')[lesson.line - 1],
          language === 'python' ? /::2/ : /continue/,
        )
        assert.ok(lesson.quiz.choices[lesson.quiz.correct])
        const change = scriptChange(source, lesson.code)
        assert.equal(change.line, lesson.line)
        assert.equal(change.removed.length, 1)
        assert.equal(change.added.length, language === 'python' ? 1 : 0)
        const second = run(first.farm, language, lesson.code)
        assert.deepEqual(second.rows, [2, 4, 6])
        assert.equal(second.farm.day, start.farm.day)
        assert.equal(second.farm.stock.wheat, 6)
        assert.equal(second.farm.harvests, 6)
        assert.equal(harvestExample(second.farm, language, source), undefined)
        assert.ok((first.duration + second.duration) / start.speed < 30000)
        assert.deepEqual(run(second.farm, language, lesson.code).rows, [])
        assert.equal(run(start.farm, language, lesson.code).farm.stock.wheat, 6)
      }
    },
  )
}

test('live coaching checks row and line coordinates, answer choices and script before display', async () => {
  const { farm, code } = coachDemoProgress()
  const after = run(farm, 'python', code).farm
  const report = coachReport(after, after.fields[0], '', [])
  assert.ok(report.length <= reportLimit)
  const example = harvestExample(after, 'python', code)
  const ask = (result) =>
    getAdvice({ code, report, image: '' }, 'test', 'test', async () =>
      Response.json({
        candidates: [
          {
            content: {
              parts: [{ thought: true, text: 'ignored' }, { text: JSON.stringify(result) }],
            },
          },
        ],
      }),
    )
  assert.deepEqual(await ask({ ...example, rows: [6, 2, 4], ignored: 1 }), example)
  for (const invalid of [
    { rows: [-1] },
    { rows: [0] },
    { rows: [2, 2] },
    { rows: [7] },
    { rows: ['2'] },
    { line: 1.5 },
    { line: 10 },
    { line: -1 },
    { note: '' },
    { code: ' '.repeat(5) },
    { code: 'x'.repeat(12001) },
    { quiz: null },
    { quiz: { ...example.quiz, correct: 2 } },
    { quiz: { ...example.quiz, choices: ['yes', 'yes '] } },
    { quiz: { ...example.quiz, choices: ['one'] } },
  ])
    await assert.rejects(ask({ ...example, ...invalid }), /Invalid response/)
})

test('the review isolates insertions, deletions, matching tails and multi-line replacements', () => {
  assert.deepEqual(scriptChange('a\nb', 'a\nx\nb'), { line: 2, removed: [], added: ['x'] })
  assert.deepEqual(scriptChange('a\nb\nb', 'a\nb'), { line: 3, removed: ['b'], added: [] })
  assert.deepEqual(scriptChange('a\nb\nc\nd', 'a\nz\nd'), {
    line: 2,
    removed: ['b', 'c'],
    added: ['z'],
  })
  assert.equal(scriptChange('a', 'a'), undefined)
})
