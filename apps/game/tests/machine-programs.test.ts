import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assignHarvester, initial, purchase, type Program } from '../src/game/farm.ts'
import {
  buyMachine,
  machines,
  renameMachine,
  transferTractor,
  visibleMachine,
} from '../src/game/machines.ts'
import {
  createFleetFile,
  jobMachine,
  linkJob,
  preferredJob,
  reconcileMachineFiles,
} from '../src/game/fleetPrograms.ts'
import { offers } from '../src/game/market.ts'
import {
  assignProgram,
  checkMachineCallers,
  duplicateProgram,
  enableFarmPlan,
  renameProgram,
  saveFile,
} from '../src/game/programLibrary.ts'
import { backupScripts, parseBackup, prepareRestore, recoveryBackup } from '../src/lib/backups.ts'
import { createNewSeasonSave, parseFarm, type Progress } from '../src/lib/saves.ts'
import { developerEdit } from '../src/server/developer.server.ts'

function sample() {
  const full = {
    ...initial(),
    balance: 45000,
    day: 88,
    contract: null,
    deliveries: offers.length,
    served: offers.map((o) => o.id),
  }
  const expanded = purchase(full, 0, 'field')
  const fleet = buyMachine(buyMachine(expanded, 'a84', 0), 'grain', 1)
  const extra = machines(fleet).find((m) => !m.primary && m.kind === 'tractor')!
  const farm = assignHarvester(
    transferTractor(renameMachine(fleet, extra.id, 'Planter'), 'tractor-1', 1),
    'grain',
    1,
  )
  farm.fields[1].priority = 1
  const programs: Program[] = [
    {
      name: 'Sow',
      role: 'machine',
      machines: ['tractor-1', extra.id],
      code: 'print(machine.name)',
      draft: 'print(',
      fields: [],
    },
    { name: 'North', role: 'field', fields: [0], code: 'machines.tractor("Planter").run("Sow")' },
    { name: 'Manager', role: 'farm', enabled: true, fields: [], code: 'fields.north.run_plan()' },
    { name: 'Old', fields: [1], code: 'print(42)' },
  ]
  const progress: Progress = {
    farm,
    programs,
    activeFile: 'Sow',
    machineId: extra.id,
    language: 'python',
    code: 'print(0)',
    speed: 5,
    follow: true,
  }
  return { name: 'Barley', createdAt: 1, lastPlayedAt: 1, progress }
}

test('a job linked on another field can run there without changing the local shift clock', () => {
  const { farm } = sample().progress
  const roster = machines(farm)
  // The primary tractors switched garages. The first tractor now works on East.
  const idle: Program = {
    name: 'Ready',
    code: 'print(machine.id)',
    role: 'machine',
    fields: [],
    machines: [],
  }
  const [linked] = linkJob(farm, [idle], idle.name, 'tractor-1', true)
  const target = jobMachine(roster, linked, 0)
  assert.equal(target?.fieldId, 1)
  assert.equal(visibleMachine(roster, target?.id, 0), undefined)
  assert.equal(visibleMachine(roster, target?.id, 1), target)
  const [shared] = linkJob(farm, [linked], linked.name, 'tractor-2', true)
  assert.equal(jobMachine(roster, shared, 0)?.id, 'tractor-2')
  assert.equal(jobMachine(roster, shared, 0, 'tractor-1'), target)
  assert.ok(visibleMachine(roster, 'harvester-grain', 0))
  assert.ok(visibleMachine(roster, 'harvester-grain', 1))
})

test('each machine remembers its own file even when the current job is shared', () => {
  const { programs, machineId } = sample().progress
  const shared = programs![0]
  const firstRow = { ...shared, name: 'First row', machines: ['tractor-1'] }
  const files = [shared, firstRow]
  const choices = { 'tractor-1': firstRow.name, [machineId!]: shared.name }
  assert.equal(preferredJob(files, 'tractor-1', choices, shared), firstRow)
  assert.equal(preferredJob(files, machineId!, choices), shared)
  assert.equal(preferredJob(files, 'harvester-grain', choices), undefined)
  const renamed = { ...firstRow, name: 'Till' }
  assert.deepEqual(reconcileMachineFiles(choices, [shared, renamed], renamed.name), {
    ...choices,
    'tractor-1': 'Till',
  })
  for (const remaining of [[shared], [shared, { ...firstRow, machines: [] }]]) {
    assert.equal(preferredJob(remaining, 'tractor-1', choices), shared)
    assert.deepEqual(reconcileMachineFiles(choices, remaining), { [machineId!]: shared.name })
  }
})

test('machine choices survive saving from Global scripts but stay with the original fleet', () => {
  const save = sample()
  const choices = { 'tractor-1': 'Sow' }
  const progress = {
    ...save.progress,
    activeFile: undefined,
    machineId: undefined,
    machineFiles: choices,
  }
  const raw = JSON.stringify({ ...save, progress })
  assert.deepEqual(parseFarm(raw).progress?.machineFiles, choices)
  assert.equal(parseFarm(developerEdit(raw, 'reset')).progress?.machineFiles, undefined)
  for (const machineFiles of [null, [], { 'tractor-1': 'Missing' }, { 'harvester-grain': 'Sow' }])
    assert.throws(
      () => parseFarm(JSON.stringify({ ...save, progress: { ...progress, machineFiles } })),
      /Invalid save/,
    )
})

test('backups keep the selected physical tractor and its draft', () => {
  const original = sample()
  const backup = parseBackup(recoveryBackup(original))
  assert.deepEqual(backup, original)
  assert.deepEqual(prepareRestore(backup, true).progress, original.progress)
  assert.ok(backupScripts(backup).some((s) => s.role === 'farm' && s.enabled))
  const restored = prepareRestore(backup, false).progress!
  assert.equal(restored.farm.workspace, undefined)
  assert.equal(restored.farm.fleet!.grain!.morning, undefined)
  assert.equal(restored.machineId, original.progress.machineId)
  assert.deepEqual(restored.programs![0], original.progress.programs![0])
  assert.ok(restored.programs!.every((p) => !p.enabled && !p.fields.length))
  assert.equal(backup.progress!.programs![2].enabled, true)
  assert.deepEqual(
    parseFarm(JSON.stringify({ ...original, progress: restored })).progress,
    restored,
  )
})

test('reset and new season keep unfinished scripts without reusing machine IDs or schedules', () => {
  const save = sample()
  const fresh = createNewSeasonSave(save, save.progress, {
    name: save.name,
    rules: ['dry'],
    preserveCreatedAt: false,
  })
  for (const next of [fresh, parseFarm(developerEdit(JSON.stringify(save), 'reset'))]) {
    const progress = next.progress!
    assert.equal(progress.machineId, undefined)
    assert.equal(progress.farm.workspace, undefined)
    assert.equal(progress.activeFile, 'Sow')
    assert.deepEqual(progress.programs![0], { ...save.progress.programs![0], machines: [] })
    assert.ok(progress.programs!.every((p) => !p.enabled && !p.fields.length))
    assert.deepEqual(parseFarm(JSON.stringify(next)).progress, progress)
  }
})

test('developer fuel and shift toggles replenish extra units without saving the simulation override', () => {
  const save = sample()
  Object.assign(save.progress.farm.extraTractors![0], { minutes: 360, fuel: 2 })
  Object.assign(save.progress.farm.extraHarvesters![0].log, { minutes: 460, fuel: 3 })
  const refilled = developerEdit(JSON.stringify(save), 'fuel')
  const farm = parseFarm(developerEdit(refilled, 'shift')).progress!.farm
  for (const unit of machines(farm)) {
    assert.equal(unit.minutes, 0)
    assert.equal(unit.fuel, unit.tank)
  }
  assert.equal(farm.runLimits, undefined)
})

test('invalid program roles, ownership, active targets and duplicate schedules fail save validation', () => {
  const save = sample()
  const [job, plan, manager, old] = save.progress.programs!
  const read = (programs: unknown[], extra: object = {}) =>
    parseFarm(
      JSON.stringify({
        ...save,
        progress: {
          ...save.progress,
          activeFile: undefined,
          machineId: undefined,
          programs,
          ...extra,
        },
      }),
    )
  for (const invalid of [
    [{ ...job, role: 'unknown' }],
    [{ ...job, helper: true }],
    [{ ...job, machines: undefined }],
    [{ ...job, machines: ['tractor-500'] }],
    [{ ...job, machines: ['tractor-1', 'tractor-1'] }],
    [{ ...job, machines: ['tractor-1', 'harvester-grain'] }],
    [{ ...job, machines: 'tractor-1' }],
    [{ ...job, fields: [0] }],
    [{ ...manager, fields: [0] }],
    [{ ...manager, enabled: 1 }],
    [manager, { ...manager, name: 'Duplicate' }],
    [plan, { ...old, fields: [0] }],
    [{ ...plan, enabled: true }],
    [{ ...old, machines: ['tractor-1'] }],
  ])
    assert.throws(() => read(invalid), /Invalid save/)
  assert.doesNotThrow(() => read([old], { activeFile: 'Old' }))
  assert.throws(() => read([old], { activeFile: 'Missing' }), /Invalid save/)
  assert.throws(() => read([job], { activeFile: 'Sow', machineId: 'tractor-2' }), /Invalid save/)
  assert.throws(() => read([job], { machineId: 'tractor-1' }), /Invalid save/)
  assert.doesNotThrow(() => read([plan], { activeFile: 'North' }))
  assert.doesNotThrow(() => read([manager], { activeFile: 'Manager' }))
})

test('assignment and duplication keep a single farm plan and one routine per field', () => {
  const programs = sample().progress.programs!
  const { programs: withCopy, program: copy } = duplicateProgram(programs, 'Manager', 'Backup')
  assert.equal(copy.enabled, false)
  const switched = enableFarmPlan(withCopy, 'Backup')
  assert.deepEqual(
    switched.filter((p) => p.enabled).map((p) => p.name),
    ['Backup'],
  )
  assert.ok(enableFarmPlan(switched, '').every((p) => !p.enabled))
  assert.throws(() => enableFarmPlan(programs, 'North'), /farm plan/)
  assert.throws(() => assignProgram(programs, 0, 'Manager'), /field plan/)
  assert.throws(() => assignProgram(programs, 0, 'Sow'), /field plan/)
  const reassigned = assignProgram(programs, 1, 'North')
  assert.deepEqual(reassigned[1].fields, [0, 1])
  assert.deepEqual(reassigned[3].fields, [])
  const job = duplicateProgram(programs, 'Sow', 'Another').program
  assert.deepEqual(job.machines, [])
  assert.equal(job.draft, undefined)
  for (const scoped of [copy, job, { ...programs[1], fields: [] }])
    assert.throws(() => saveFile(scoped, 'farm.wait()', 'python'), /Daily scripts/)
})

test('saved machine calls guard rename and deletion without treating comments or logs as calls', () => {
  const [job, plan] = sample().progress.programs!
  assert.throws(() => renameProgram([job, plan], 'Sow', 'Seed'), /North/)
  const ts: Program = {
    ...plan,
    language: 'typescript',
    code: "machines.tractor().run('Sow', Crop.Wheat);",
  }
  assert.throws(() => checkMachineCallers([ts], job), /North/)
  assert.throws(() => checkMachineCallers([{ ...ts, role: undefined, fields: [] }], job), /North/)
  assert.throws(
    () => checkMachineCallers([{ ...ts, code: 'tractor.run(/* crop */ `Sow`)' }], job),
    /North/,
  )
  const other = { ...plan, code: '# m.run("Sow")\nprint(\'m.run("Sow")\')' }
  const renamed = renameProgram([job, other], 'Sow', 'Seed').program
  assert.deepEqual(renamed.machines, job.machines)
})

test('new blank files round-trip before typing and cannot be scheduled until saved', () => {
  const farm = initial()
  const global = createFleetFile(farm, [], 'global', 'python', 'Manager', '', false)
  const programs = createFleetFile(
    farm,
    global,
    { role: 'machine', machineId: 'tractor-1' },
    'typescript',
    'Drive',
    '',
    false,
  )
  const progress = {
    farm,
    programs,
    code: 'print(1)',
    speed: 5,
    follow: true,
    machineId: 'tractor-1',
    activeFile: 'Drive',
  }
  const save = { name: 'Example', createdAt: 1, lastPlayedAt: 1, progress }
  assert.deepEqual(parseFarm(JSON.stringify(save)).progress, progress)
  assert.equal(programs[1].code, '')
  assert.deepEqual(programs[1].machines, ['tractor-1'])
  assert.throws(() => assignProgram(programs, 0, 'Manager'), /“Manager” is empty/)
  assert.throws(
    () => createFleetFile(farm, programs, 'global', 'python', 'Drive', '', false),
    /taken/,
  )
})
