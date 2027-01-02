import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { apiFor } from '../src/game/api.ts'
import { lessonsFor, searchLessons } from '../src/game/apiLessons.ts'
import { apiReferenceFor } from '../src/game/apiSearch.ts'
import { findDaily } from '../src/game/challenges/daily.ts'
import { challenges, findChallenge } from '../src/game/challenges/registry.ts'
import { scoreRun } from '../src/game/challenges/score.ts'
import { coachDemoProgress } from '../src/game/coachDemo.ts'
import { gear, initial, newGame, purchase, quote } from '../src/game/farm.ts'
import { rowReport } from '../src/game/fieldReport.ts'
import { bayTravel, machineSpecs } from '../src/game/harvesters.ts'
import { compilePlan } from '../src/game/planner.ts'
import { lessons } from '../src/game/practice/lessons.ts'
import { pythonRunner } from '../src/game/python.ts'
import { member } from '../src/game/pythonValues.ts'
import { scriptTypes } from '../src/game/scriptTypes.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { suggestions } from '../src/game/workspaceLanguage.ts'
import { solutions } from './fixtures/challenge-solutions.mjs'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
const refused = /farm\.harvest\(\) is off in practice and challenges\. Harvest with the tractor/
const lesson = (id) => lessons.find((l) => l.id === id)
const dailies = [1, 2, 3, 4].map((n) => findDaily('daily-2027-01-0' + n))

const practiceSolutions = {
  priority: {
    python: (code) =>
      code.replace(
        'for row in ripe:',
        'ripe.sort(key=lambda row: row.crates, reverse=True)\nfor row in ripe:',
      ),
    typescript: (code) =>
      code.replace(
        'for (const row of ripe)',
        'ripe.sort((a, b) => b.crates - a.crates);\nfor (const row of ripe)',
      ),
  },
  harvest: {
    python: (code) =>
      code
        .replace('can_work(row)', 'can_work(row, pair=True)')
        .replace('tractor.work(row)', 'tractor.work_pair(row)'),
    typescript: (code) =>
      code
        .replace('canWork(row)', 'canWork(row, Crop.Wheat, true)')
        .replace('tractor.work(row)', 'tractor.workPair(row)'),
  },
  perishables: {
    python: (code) =>
      code.replace(
        'for row in field.rows:',
        'for row in sorted(field.rows, key=lambda r: r.pick_by or 99):',
      ),
    typescript: (code) =>
      code.replace(
        'of field.rows)',
        'of [...field.rows].sort((a, b) => (a.pickBy ?? 99) - (b.pickBy ?? 99)))',
      ),
  },
}

for (const language of ['python', 'typescript']) {
  const run = (code, farm, options) => compilePlan(runners, code, farm, { language, ...options })
  const labels = async (code, practice) =>
    (await suggestions(code, code.length, language, [], undefined, practice)).map((o) => o.label)

  test(`${language} refuses farm.harvest in every exercise and challenge`, () => {
    for (const { id, start } of [...lessons, ...challenges, ...dailies]) {
      assert.throws(() => run('farm.harvest(Crop.Wheat)', start()), refused, id)
      // The rule survives a day change.
      assert.throws(() => run('farm.wait(1)\nfarm.harvest(Crop.Wheat)', start()), refused, id)
    }
  })

  test(`${language} harvest exercises still pass with the tractor`, () => {
    for (const [id, fix] of Object.entries(practiceSolutions)) {
      const exercise = lesson(id)
      const crops = [...new Set(exercise.start().fields[0].rows.map((row) => row.crop))]
      const shortcut = crops.map((crop) => `farm.harvest(Crop.${member(crop)})`).join('\n')
      assert.throws(() => run(shortcut, exercise.start()), refused, id)
      const steps = run(fix[language](exercise.starter[language]), exercise.start())
      assert.equal(exercise.check(steps.at(-1).state, steps).done, true, id)
    }
    const fleet = lesson('fleet')
    const steps = run(
      fleet.starter[language].replace('farm.need(crop)', 'farm.shortage(crop)'),
      fleet.start(),
      {
        programs: fleet.programs[language],
      },
    )
    assert.equal(fleet.check(steps.at(-1).state, steps).done, true)
  })

  test(`${language} challenge solutions still earn gold`, () => {
    for (const id of ['turnaround', 'corn-clock', 'read-the-soil', 'crop-relay']) {
      const challenge = findChallenge(id)
      const code = solutions[id].gold[language]
      assert.equal(scoreRun(challenge, run(code, challenge.start()), code, language).medal, 'gold')
    }
  })

  test(`${language} keeps farm.harvest on farms and in the debug demo`, () => {
    const farm = newGame()
    Object.assign(farm.fields[0].rows[0], { state: 'ripe', crop: 'wheat', readyDay: 1 })
    assert.equal(run('farm.harvest(Crop.Wheat)', farm).at(-1).state.harvests, 1)
    // A stray flag in a save cannot turn it off on a player's farm.
    assert.equal(
      run('farm.harvest(Crop.Wheat)', { ...farm, tractorHarvest: true }).at(-1).state.harvests,
      1,
    )
    assert.equal(run('farm.harvest(Crop.Wheat)', coachDemoProgress().farm).at(-1).state.harvests, 6)
  })

  test(`${language} practice reference and completions leave out farm.harvest`, async () => {
    const listed = (practice) =>
      apiReferenceFor(language, undefined, practice).some((e) =>
        e.heading.startsWith('farm.harvest('),
      )
    const typed = (practice) =>
      scriptTypes(language, undefined, [], practice).includes('harvest(self, crop') ||
      scriptTypes(language, undefined, [], practice).includes('harvest(crop: Crop)')
    for (const practice of [true, false]) {
      assert.equal(listed(practice), !practice)
      assert.equal(typed(practice), !practice)
      assert.equal((await labels('farm.', practice)).includes('harvest'), !practice)
      assert.ok((await labels('farm.', practice)).includes('wait'))
      assert.ok((await labels('tractor.', practice)).includes('harvest'))
      assert.ok((await labels('Attachment.', practice)).includes('Harvester'))
    }
  })

  test(`${language} farm guidance does not teach tractor harvesting`, () => {
    for (const role of ['global', 'tractor']) {
      const text = apiFor(language, role)
        .map((entry) => entry.join(' '))
        .join('\n')
      assert.doesNotMatch(
        text,
        /paired harvest|Harvest adds crates|Attachment\.Harvester|tractor\.harvest/,
      )
      assert.doesNotMatch(scriptTypes(language, role), /Harvester = "harvester"/)
    }
    const guide = lessonsFor(language, true)
    const names = apiFor(language, 'global')
      .map(([name]) => name)
      .join(' ')
    for (const { description, concept, more, image } of guide) {
      const copy = [description, concept, more?.explanation].join(' ')
      assert.doesNotMatch(copy, /paired harvest|cutting attachment|wide harvester|\w+\.\w+\(/)
      for (const [, token] of copy.matchAll(/`([^`]+)`/g))
        if (token.includes('.')) assert.ok(names.includes(token), token)
      if (image) assert.ok(existsSync(new URL('../public' + image.src, import.meta.url)), image.src)
    }
    assert.equal(searchLessons(guide, 'farm.harvest')[0].id, 'harvest')
    assert.deepEqual(searchLessons(guide, 'attachment.harvester'), [])
    assert.ok(lessonsFor(language).every((l) => !l.image))
  })
}

test('the expansion warning counts only the tractor’s own jobs on a farm', () => {
  const detail = (farm, ...items) => {
    let now = { ...farm, balance: 20000, served: ['bakery', 'grocer'] }
    for (const item of items) now = purchase(now, 0, item)
    return quote(now, now.fields[0], 'expand').detail
  }
  assert.match(detail(initial()), /daily wheat harvest/)
  assert.equal(detail(newGame()), gear.expand.detail)
  assert.match(detail(newGame(), 'expand'), /daily wheat harvest, upgrade the engine/)
  assert.equal(detail(newGame(), 'expand', 'expand', 'drill'), gear.expand.detail)
})

test('the field report on a farm estimates the harvester’s trip', () => {
  const farm = newGame()
  const field = farm.fields[0]
  Object.assign(field.rows[0], { state: 'ripe', crop: 'wheat', readyDay: 1 })
  Object.assign(field.rows[1], { state: 'growing', crop: 'wheat', readyDay: 2, moisture: 60 })
  field.minutes = 720
  const report = rowReport(farm, field, 0)
  assert.equal(report.blocker, '')
  assert.equal(report.minutes, machineSpecs.grain.pass + 2 * bayTravel)
  assert.match(report.facts.join(' '), /farm\.harvest\(Crop\.Wheat\)/)
  for (const index of [0, 1])
    assert.doesNotMatch(rowReport(farm, field, index).facts.join(' '), /use the tractor/)
  farm.stock.wheat = 24
  assert.match(rowReport(farm, field, 0).blocker, /Not enough storage/)
})

test('the field report in practice and challenges leaves out fleet harvesters', () => {
  for (const farm of [lesson('harvest').start(), findChallenge('dry-spell').start()])
    assert.doesNotMatch(rowReport(farm, farm.fields[0], 0, false).facts.join(' '), /Fleet/)
  const debug = coachDemoProgress().farm
  assert.match(rowReport(debug, debug.fields[0], 0).facts.join(' '), /Fleet/)
})
