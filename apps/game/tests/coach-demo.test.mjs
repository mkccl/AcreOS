import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import {
  coachDemoProgress,
  debugPresets,
  harvestExample,
  harvestGoal,
  starters,
} from '../src/game/coachDemo.ts'
import { coachPrompt } from '../src/game/coachPrompt.ts'
import { coachReport, reportLimit } from '../src/game/coachReport.ts'
import { getAdvice } from '../src/game/gemini.server.ts'
import { guestContext, guestRequest } from '../src/game/guestCoach.ts'
import { localLesson, scriptChange } from '../src/game/lesson.ts'
import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import { pythonRunner } from '../src/game/python.ts'
import { advise } from '../src/game/scripts.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { withParking } from '../src/game/yard.ts'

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

const presetExpectations = {
  skipped: {
    crates: 3,
    hasExample: true,
    fix: {
      python: (code) => code.replace('[::2]', ''),
      typescript: (code) => code.replace('  if (row.index % 2 === 1) continue;\n', ''),
    },
    checkAfter(farm) {
      assert.deepEqual(
        farm.fields[0].rows.map((r) => r.state),
        ['soil', 'ripe', 'soil', 'ripe', 'soil', 'ripe'],
      )
    },
  },
  sections: {
    crates: 0,
    hasExample: false,
    fix: {
      python: (code) => code.replace('tractor.route[:4]', 'tractor.route'),
      typescript: (code) => code.replace('tractor.route.slice(0, 4)', 'tractor.route'),
    },
    checkAfter(farm) {
      assert.ok(farm.fields[0].rows.every((r) => r.state === 'ripe'))
      assert.ok(
        farm.fields[0].rows.every(
          (r) => (r.progress?.sections.length ?? 0) > 0 && r.progress.sections.length < 5,
        ),
      )
    },
  },
  unmoved: {
    crates: 1,
    hasExample: false,
    fix: {
      python: (code) =>
        code.replace(
          '        if tractor.can_work():',
          '        tractor.move(row)\n        if tractor.can_work():',
        ),
      typescript: (code) =>
        code.replace(
          '  if (tractor.canWork()) {',
          '  tractor.move(row);\n  if (tractor.canWork()) {',
        ),
    },
    checkAfter(farm) {
      assert.deepEqual(
        farm.fields[0].rows.map((r) => r.state),
        ['soil', 'ripe', 'ripe', 'ripe', 'ripe', 'ripe'],
      )
    },
  },
}

test('all three debug presets run cleanly, produce bounded reports, and finish in place with a 1-line fix', () => {
  assert.deepEqual(
    debugPresets.map((preset) => preset.id),
    ['skipped', 'sections', 'unmoved'],
  )
  for (const preset of debugPresets) {
    const expected = presetExpectations[preset.id]
    const progress = coachDemoProgress(preset.id)
    assert.equal(progress.code, preset.starters.python)
    assert.equal(progress.otherDrafts.typescript.code, preset.starters.typescript)

    for (const language of ['python', 'typescript']) {
      const source = preset.starters[language]
      assert.equal(harvestExample(progress.farm, language, source), undefined)

      const first = run(progress.farm, language, source)
      assert.equal(first.farm.stock.wheat, expected.crates)
      expected.checkAfter(first.farm)

      const report = coachReport(first.farm, first.farm.fields[0], '', [])
      assert.ok(report.length <= reportLimit)
      assert.doesNotThrow(() => JSON.parse(report))

      const example = harvestExample(first.farm, language, source)
      if (expected.hasExample) assert.ok(example)
      else assert.equal(example, undefined)

      const fixed = expected.fix[language](source)
      const change = scriptChange(source, fixed)
      assert.ok(change)
      assert.ok(change.removed.length <= 1 && change.added.length <= 1)

      const second = run(first.farm, language, fixed)
      assert.equal(second.farm.day, progress.farm.day)
      assert.equal(second.farm.stock.wheat, 6)
      assert.equal(second.farm.harvests, 6)
      assert.equal(harvestGoal.check(second.farm).done, true)
      assert.equal(run(progress.farm, language, fixed).farm.stock.wheat, 6)
    }
  }
})

const lessonExpectations = {
  skipped: {
    rows: [2, 4, 6],
    line: { python: /field\.rows\[::2\]/, typescript: /row\.index % 2 === 1/ },
    question: /\[::2\]|continue/,
  },
  sections: {
    rows: [1, 2, 3, 4, 5, 6],
    line: { python: /tractor\.route\[:4\]/, typescript: /tractor\.route\.slice\(0, 4\)/ },
    question: /after 4 of a row's 5 sections/,
  },
  unmoved: {
    rows: [2, 3, 4, 5, 6],
    line: { python: /tractor\.can_work\(\)/, typescript: /tractor\.canWork\(\)/ },
    question: /`row` changes to the next row.*where does the tractor work/,
  },
}

function assertFinishes(farm, language, code) {
  assert.doesNotMatch(code, /farm\.harvest|Attachment\.Cultivator/)
  const { farm: after } = run(farm, language, code)
  assert.equal(after.stock.wheat, 6)
  assert.equal(after.harvests, 6)
  assert.equal(after.day, farm.day)
  assert.equal(harvestGoal.check(after).done, true)
}

for (const preset of debugPresets) {
  for (const language of ['python', 'typescript']) {
    test(`the local hint explains and fixes ${preset.id} in ${language}`, () => {
      const expected = lessonExpectations[preset.id]
      const source = preset.starters[language]
      const { farm } = run(coachDemoProgress(preset.id).farm, language, source)
      const local = localLesson(farm, 0, language, source, '')
      assert.deepEqual(local.rows, expected.rows)
      assert.ok(local.line > 0)
      assert.match(source.split('\n')[local.line - 1], expected.line[language])
      assert.ok(local.note)
      assert.match(local.quiz.question, expected.question)
      assert.equal(new Set(local.quiz.choices).size, 2)
      assert.ok(local.quiz.choices[local.quiz.correct])
      assert.ok(local.quiz.explanation)

      assert.equal(local.code, presetExpectations[preset.id].fix[language](source))
      const change = scriptChange(source, local.code)
      assert.equal(change.line, local.line)
      assert.ok(change.removed.length <= 1 && change.added.length <= 1)
      assertFinishes(farm, language, local.code)
    })
  }
}

const starterOf = (id, language) => debugPresets.find((p) => p.id === id).starters[language]

test('the local hint handles variations of the short route and the missing move', () => {
  const start = coachDemoProgress().farm
  const short = `# Harvest six rows of wheat. Start each row from the garage.
for row in field.rows:
    if row.state == RowState.Ripe:
        tractor.drive_to_field()
        tractor.move(row)
        for step in tractor.route[:4]:
            tractor.move(step)
            tractor.work(row)
        tractor.park()`
  const sections = starterOf('sections', 'python')
  const unmoved = starterOf('unmoved', 'python')
  const cases = [
    ['python', short, short.replace('[:4]', '')],
    ['python', sections.replace('[:4]', '[:-1]'), sections.replace('[:4]', '')],
    ['python', sections.replace('[:4]', '[0:3]'), sections.replace('[:4]', '')],
    [
      'typescript',
      starterOf('sections', 'typescript').replace('(0, 4)', '(0, -1)'),
      starterOf('sections', 'typescript').replace('.slice(0, 4)', ''),
    ],
    [
      'python',
      unmoved.replace('can_work()', 'can_work(row)'),
      presetExpectations.unmoved.fix.python(unmoved).replace('can_work()', 'can_work(row)'),
    ],
  ]
  for (const [language, source, fixed] of cases) {
    const { farm } = run(start, language, source)
    const local = localLesson(farm, 0, language, source, '')
    assert.equal(local.code, fixed)
    assertFinishes(farm, language, local.code)
  }

  // A second run of the short route finishes some rows and leaves others.
  const twice = run(run(start, 'python', sections).farm, 'python', sections).farm
  const left = twice.fields[0].rows.flatMap((r, i) => (r.state === 'ripe' ? [i + 1] : []))
  assert.ok(left.length > 0 && left.length < 6)
  const again = localLesson(twice, 0, 'python', sections, '')
  assert.deepEqual(again.rows, left)
  assertFinishes(twice, 'python', again.code)

  // Less familiar scripts get a ready-made harvest loop.
  const counted = `tractor.drive_to_field()
for row in field.rows:
    tractor.move(row)
    for i in range(3):
        tractor.move(tractor.route[0])
        tractor.work()`
  const both = unmoved.replace('tractor.route', 'tractor.route[:3]')
  for (const [source, line] of [
    [counted, 4],
    [both, 7],
  ]) {
    const { farm } = run(start, 'python', source)
    const local = localLesson(farm, 0, 'python', source, '')
    assert.equal(local.line, line)
    assert.ok(local.quiz)
    assertFinishes(farm, 'python', local.code)
  }
})

test('harvest hints leave errors, other tools and regular farms alone', () => {
  const source = starterOf('unmoved', 'python')
  const { farm } = run(coachDemoProgress().farm, 'python', source)
  const usual = (f, error = '', role) => ({
    ...advise(f, source, error, 0, 'python', role),
    line: error ? 4 : 0,
  })
  const error = 'Line 4 · Oops'
  assert.deepEqual(localLesson(farm, 0, 'python', source, error), usual(farm, error))
  for (const role of ['global', 'tractor', 'harvester', 'field', 'farm'])
    assert.deepEqual(localLesson(farm, 0, 'python', source, '', false, role), usual(farm, '', role))

  const yarded = withParking(farm)
  assert.deepEqual(localLesson(yarded, 0, 'python', source, ''), usual(yarded))
  const other = { ...farm, fields: [{ ...farm.fields[0], tool: 'cultivator' }] }
  assert.deepEqual(localLesson(other, 0, 'python', source, ''), usual(other))
  const late = { ...farm, fields: [{ ...farm.fields[0], minutes: 700 }] }
  assert.deepEqual(localLesson(late, 0, 'python', source, ''), usual(late))
  const full = { ...farm, stock: { ...farm.stock, wheat: 24 } }
  assert.deepEqual(localLesson(full, 0, 'python', source, ''), usual(full))

  const helper = `def go(row):\n    tractor.move(row)\ntractor.drive_to_field()\nfor row in field.rows:\n    go(row)\n    tractor.work()`
  assert.equal(localLesson(farm, 0, 'python', helper, '').quiz, undefined)
})

test('guest prompts for every debug preset explain harvesting with the tractor', () => {
  for (const preset of debugPresets) {
    for (const language of ['python', 'typescript']) {
      const source = preset.starters[language]
      const { farm } = run(coachDemoProgress(preset.id).farm, language, source)
      const context = guestContext(
        JSON.parse(JSON.stringify(guestRequest(farm, language, source, '', []))),
      )
      assert.equal(JSON.parse(context.report).field.tool, 'harvester')
      const prompt = coachPrompt(language, context.report, context.context)
      assert.match(prompt, /Every run starts in the garage/)
      assert.match(prompt, /Attachment\.Harvester is already attached/)
      assert.match(prompt, /completedSections/)
      assert.match(prompt, /one-line edit/)
      assert.match(prompt, /Do not replace it with farm\.harvest\(\)/)
      assert.doesNotMatch(
        prompt,
        /farm\.harvest\(Crop|route changes|in the parking yard|Crop\.Carrot —/,
      )
      const [guide, example] = prompt.split('API guide:\n')[1].split('\nExample:\n')
      assert.match(guide, /tractor\.harvest\(row\)/)
      assert.match(guide, /^Crop\.Wheat — /m)
      assert.ok(guide.includes(language === 'python' ? 'tractor.can_work(' : 'tractor.canWork('))
      assertFinishes(farm, language, example)
    }
  }
})
