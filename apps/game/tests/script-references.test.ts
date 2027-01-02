import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initial, type Program } from '../src/game/farm.ts'
import { createFleetFile, linkJob } from '../src/game/fleetPrograms.ts'
import {
  checkMachineCallers,
  duplicateProgram,
  renameProgram,
  saveFile,
} from '../src/game/programLibrary.ts'
import { jobAt, jobLinks } from '../src/game/scriptCalls.ts'
import {
  jobHash,
  linkedScript,
  machineCall,
  readJobHash,
  withScriptIds,
} from '../src/game/scriptReferences.ts'
import { firstRowStarter, initialScripts, tractorStarter } from '../src/game/starterScripts.ts'
import { parseFarm } from '../src/lib/saves.ts'

const unit = { kind: 'tractor', id: 'tractor-1' } as const
const farm = initial()
const [job] = createFleetFile(
  farm,
  [],
  { role: 'machine', machineId: unit.id },
  'python',
  'Till',
  'print(1)',
  false,
)
const id = job.scriptId!

test('job IDs survive edits and renaming while duplicates receive their own IDs', () => {
  const call = machineCall(unit, id)
  const caller: Program = { name: 'Daily', fields: [], code: call }
  const edited = saveFile(job, 'print(2)', 'python')
  const { programs, program } = renameProgram([edited, caller], 'Till', 'Work')
  assert.equal(program.scriptId, id)
  assert.throws(() => checkMachineCallers(programs, program), /Daily/)
  const copy = duplicateProgram(programs, 'Work', 'Copy').program
  assert.ok(copy.scriptId)
  assert.notEqual(copy.scriptId, id)
  assert.deepEqual(copy.machines, [])
  assert.equal(jobAt(jobLinks(call, 'python', programs), call.indexOf(id))?.name, 'Work')
  const detached = linkJob(farm, programs, 'Work', unit.id, false)
  assert.equal(linkedScript(detached, unit.id, id), undefined)
  assert.equal(jobAt(jobLinks(call, 'python', detached), call.indexOf(id)), undefined)
  assert.throws(() => renameProgram(programs, 'Work', id), /reserved/)
})

test('farm links identify the saved slot, vehicle and job without embedding the source', () => {
  const hash = jobHash('sprout', unit.id, id)
  assert.deepEqual(readJobHash(hash), { slot: 'sprout', machineId: unit.id, scriptId: id })
  assert.doesNotMatch(hash, /print|Till/)
  assert.equal(readJobHash('#script=shared'), undefined)
  assert.equal(readJobHash(hash + '&script=shared'), undefined)
  assert.equal(readJobHash('#job=broken'), undefined)
  assert.equal(linkedScript([job], 'harvester-grain', id), undefined)
  assert.equal(linkedScript([job], unit.id, id), job)
})

test('save validation refuses duplicate, ambiguous or malformed script IDs', () => {
  const parse = (programs: Program[]) =>
    parseFarm(
      JSON.stringify({
        name: 'Save',
        createdAt: 1,
        lastPlayedAt: 1,
        progress: { farm, code: '', speed: 5, follow: true, programs },
      }),
    )
  assert.equal(parse([job]).progress!.programs![0].scriptId, id)
  assert.throws(() => parse([job, { ...job, name: 'Other' }]), /Invalid save/)
  assert.throws(() => parse([{ ...job, scriptId: 'broken' }]), /Invalid save/)
  assert.throws(() => parse([{ ...job, name: id }]), /Invalid save/)
  assert.throws(
    () => parse([{ name: 'Other', code: 'print(1)', fields: [], scriptId: id }]),
    /Invalid save/,
  )
})

test('old starters adopt one ID for both languages without rewriting user calls', () => {
  const old = { ...job, name: 'First row', scriptId: undefined, code: firstRowStarter.python + '\ntractor.park()' }
  const call = machineCall(unit, old.name)
  const code =
    '# Click a vehicle to edit its scripts.\nfor unit in machines.all:\n    print(unit.name, unit.id, unit.scripts)\n\n' +
    call
  const ts =
    '// Click a vehicle to edit its scripts.\nfor (const unit of machines.all) {\n  console.log(unit.name, unit.id, unit.scripts);\n}\n\n' +
    call +
    ';'
  const progress = {
    farm,
    code,
    speed: 5,
    follow: true,
    programs: [old],
    otherDrafts: { typescript: { code: ts } },
  }
  const { editor, programs } = initialScripts(farm, progress)
  assert.ok(editor.code.includes(programs[0].scriptId!))
  assert.equal(programs[0].code, tractorStarter('python'))
  assert.equal(programs[0].name, 'Whole field')
  assert.ok(editor.otherDrafts!.typescript!.code.includes(programs[0].scriptId!))
  assert.equal(withScriptIds(programs), programs)
  assert.equal(initialScripts(farm, { ...progress, code: call }).editor.code, call)
  assert.equal(old.scriptId, undefined)
})

for (const language of ['python', 'typescript'] as const) {
  test(language + ' updates the single-click hint only in untouched starters', () => {
    const { editor, programs } = initialScripts(farm)
    const source = language === 'python' ? editor.code : editor.otherDrafts!.typescript!.code
    const code = source.replace('Click an underlined', 'Ctrl-click or Cmd-click a')
    assert.notEqual(source, code)
    const progress = { farm, code, programs, language, speed: 5, follow: true }
    assert.equal(initialScripts(farm, progress).editor.code, source)
    const custom = code + '\nprint(7)'
    assert.equal(initialScripts(farm, { ...progress, code: custom }).editor.code, custom)
  })

  test(language + ' marks only the clickable ID ranges of actual job calls', () => {
    const call = machineCall(unit, id)
    const source = [
      (language === 'python' ? '# ' : '// ') + call,
      "print('" + call + "')",
      'driver.run("First row")',
      'driver.run("#000000")',
      machineCall({ ...unit, id: 'tractor-2' }, id),
      call + '; driver.run(\n  "' + id + '", Crop.Wheat)',
    ].join('\n')
    const links = jobLinks(source, language, [job])
    assert.equal(links.length, 2)
    assert.equal(links[0].machineId, unit.id)
    assert.equal(links[0].from, source.lastIndexOf(call) + call.indexOf(id))
    for (const link of links) {
      assert.equal(source.slice(link.from, link.to), id)
      assert.equal(jobAt(links, link.from), link)
      assert.equal(jobAt(links, link.to - 1), link)
      assert.equal(jobAt(links, link.to), undefined)
    }
    assert.deepEqual(jobLinks(source, language, []), [])
  })
}
