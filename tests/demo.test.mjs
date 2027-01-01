import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { buyerProgress } from '../src/game/buyerProgress.ts'
import { cashStatement } from '../src/game/cashFlow.ts'
import { demoProgress } from '../src/game/demo.ts'
import { selectDraft } from '../src/game/drafts.ts'
import { compilePlan } from '../src/game/planner.ts'
import { emptyStock } from '../src/game/crops.ts'
import { timeline } from '../src/game/playback.ts'
import { pythonRunner } from '../src/game/python.ts'
import { newReport, recordCommit, reportTotals } from '../src/game/runReport.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { parseFarm } from '../src/lib/saves.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

for (const language of ['python', 'typescript']) {
  test(language + ' demo delivers to the seventh buyer on the played campaign budget', () => {
    const progress = demoProgress()
    const { farm, programs, fieldId } = progress
    const { code } = selectDraft(progress, language, '')
    const opening = buyerProgress(farm)
    assert.equal(opening.count, 6)
    assert.equal(opening.left.length, 13)
    assert.ok(opening.left.some(({ offer }) => offer.id === 'supermarket'))
    assert.deepEqual(
      farm.net,
      cashStatement(farm)
        .days.slice(0, -1)
        .map((d) => d.net),
    )
    const steps = compilePlan(runners, code, farm, { programs, language, fieldId })
    const clips = timeline(farm, steps)
    assert.deepEqual(progress, demoProgress(), 'preview must not change the starting farm')
    assert.deepEqual(
      clips
        .filter(({ step }) => !step.program && step.kind === 'print')
        .map(({ step }) => step.message),
      ['Missing 3', 'To plant 0', 'Next deadline 43'],
    )
    let playing = farm
    const report = newReport()
    for (const { step } of clips) {
      assert.ok(!step.error, step.message)
      recordCommit(report, playing, step)
      playing = step.state
    }
    assert.equal(playing.day, 40)
    assert.equal(playing.missed, 0)
    assert.equal(playing.deliveries, 9)
    assert.equal(playing.balance, 28093)
    const finished = buyerProgress(playing)
    assert.equal(finished.complete, false)
    assert.equal(finished.count, 7)
    assert.equal(finished.left.length, 12)
    assert.deepEqual(playing.served, [...farm.served, 'supermarket'])
    assert.deepEqual(playing.contract, { id: 'supermarket', due: 43 })
    assert.deepEqual(playing.stock, { ...emptyStock(), wheat: 36, carrot: 9, corn: 5 })
    assert.deepEqual(reportTotals(report.days), { crates: 20, deliveries: 1, net: 1720 })
    assert.equal(cashStatement(playing).days.at(-1).seed, 780)
    assert.equal(playing.fields[2].minutes, 636)
    assert.deepEqual(playing, steps.at(-1).state)
  })
}

test('restarting rebuilds independent fields, assignments, drafts and cash history', () => {
  const first = demoProgress()
  const fresh = demoProgress()
  const copy = parseFarm(
    JSON.stringify({
      name: 'Clover Steps',
      createdAt: 1,
      lastPlayedAt: 2,
      progress: first,
    }),
  )
  first.programs[0].fields.pop()
  first.farm.fields[1].rows[2].state = 'ripe'
  first.otherDrafts.typescript.code = 'console.log(1)'
  first.farm.cashFlow[0].orders = 1
  assert.deepEqual(fresh, copy.progress)
  assert.deepEqual(demoProgress(), fresh)
})
