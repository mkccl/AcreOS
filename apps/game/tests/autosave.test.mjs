import assert from 'node:assert/strict'
import { test } from 'node:test'
import { failedFile } from '../src/game/coachFiles.ts'
import { coachHint } from '../src/game/coachRequest.ts'
import { newGame } from '../src/game/farm.ts'
import { createFleetFile } from '../src/game/fleetPrograms.ts'
import { compilePlan } from '../src/game/planner.ts'
import { planRequest } from '../src/game/planRequest.ts'
import { editFile } from '../src/game/programLibrary.ts'
import { runners } from './fixtures/scriptWorker.mjs'

const farm = newGame()

function play(code, language, programs, scheduled = false) {
  const {
    code: source,
    farm: start,
    ...options
  } = planRequest({
    code,
    language,
    farm,
    fieldId: 0,
    programs,
    scheduled,
  })
  return compilePlan(runners, source, start, options)
}
function failure(...args) {
  try {
    play(...args)
  } catch (error) {
    return error.message
  }
  assert.fail('The run should fail')
}

for (const language of ['python', 'typescript']) {
  const say = (text) => (language === 'python' ? `print("${text}")` : `console.log("${text}");`)
  const blank = createFleetFile(
    farm,
    [],
    { role: 'machine', machineId: 'tractor-1' },
    language,
    'Wheat job',
    '',
    false,
  )
  const call = `machines.tractor("tractor-1").run("${blank[0].scriptId}")`

  test(language + ' calls run the latest edits of a job', () => {
    const programs = editFile(blank, 'Wheat job', say('fresh'))
    assert.equal(programs[0].draft, undefined)
    assert.ok(play(call, language, programs).some((s) => s.kind === 'print' && s.value === 'fresh'))
  })

  test(language + ' explains an empty job and points at it', () => {
    const error = failure(call, language, blank)
    assert.match(error, /^Line 1 · .*Wheat job · This script is empty\. Open it and add some code/)
    assert.deepEqual(failedFile(error, blank), { name: 'Wheat job', line: 0 })
    const hint = coachHint({ farm, fieldId: 0 }, call, language, error, false, { programs: blank })
    assert.match(hint.note, /“Wheat job” has no code yet/)
    assert.equal(hint.noFix, true)
    assert.equal(hint.line, 1)
  })

  test(language + ' reports an unfinished job instead of older code', () => {
    const programs = editFile(
      editFile(blank, 'Wheat job', say('old')),
      'Wheat job',
      say('new') + '\n) ]',
    )
    assert.equal(programs[0].code, say('old'))
    const error = failure(call, language, programs)
    assert.match(error, /Wheat job · Line 2 · Check .* Open that script and fix it\.$/)
    assert.deepEqual(failedFile(error, programs), { name: 'Wheat job', line: 2 })
    const hint = coachHint({ farm, fieldId: 0 }, call, language, error, false, { programs })
    assert.match(hint.note, /“Wheat job”, on line 2/)
  })

  test(language + ' explains empty helpers and unfinished schedules', () => {
    const helper = { name: 'Tools', language, helper: true, fields: [], code: say('a'), draft: '' }
    const error = failure('use("Tools")', language, [helper])
    assert.match(error, /^Tools · This helper is empty\./)
    assert.equal(failedFile(error, [helper]).name, 'Tools')

    const daily = { name: 'Daily', language, fields: [0], code: say('a'), draft: '' }
    const steps = play('', language, [daily], true)
    assert.match(
      steps.find((s) => s.error).message,
      /This script is empty\. Open it and add some code, or turn off its schedule\./,
    )
    const nested = { ...daily, code: 'use("Tools")', draft: undefined }
    const helped = play('', language, [nested, helper], true).find((s) => s.error).message
    assert.doesNotMatch(helped, /fix it/)
  })
}
