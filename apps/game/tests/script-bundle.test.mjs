import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deflateRawSync } from 'node:zlib'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { demoProgress } from '../src/game/demo.ts'
import { initial, MAX_CODE, MAX_PROGRAMS, newGame, purchase } from '../src/game/farm.ts'
import { wheatRotation } from '../src/game/fleetPrograms.ts'
import { compilePlan } from '../src/game/planner.ts'
import { bundle as withHelpers } from '../src/game/prepare.ts'
import {
  exportFilename,
  importProgram,
  parseProgramFile,
  readProgramFile,
  serializeBundle,
} from '../src/game/programFiles.ts'
import { pythonRunner } from '../src/game/python.ts'
import {
  collectBundle,
  importBundle,
  MAX_BUNDLE_BYTES,
  MAX_BUNDLE_FILES,
  planBundle,
  readBundle,
  suggestBundleName,
} from '../src/game/scriptBundle.ts'
import {
  addBundleToDemo,
  addSharedScriptToSave,
  DAMAGED_SHARE_LINK_ERROR,
  decodeScriptShareToken,
  encodeScriptShareToken,
  saveTarget,
  shareInput,
  suggestSharedName,
} from '../src/game/scriptShare.ts'
import { freshScripts } from '../src/game/starterScripts.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { FarmStore } from '../src/lib/farmStore.ts'
import { parseFarm } from '../src/lib/saves.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
const run = (farm, program, programs, options) =>
  compilePlan(runners, program.code, farm, {
    language: program.language,
    program,
    programs,
    ...options,
  })
const ran = (steps) => [...new Set(steps.map((s) => s.program).filter(Boolean))]

const token = (version, value, mode = 'r') => {
  const raw = Buffer.from(JSON.stringify(value))
  return `${version}.${mode}.${(mode === 'z' ? deflateRawSync(raw) : raw).toString('base64url')}`
}
const wrap = (...scripts) => ({ format: 'acreos-scripts', version: 1, scripts })
const job = (name, id, code = 'print(machine.name)', extra) => ({
  name,
  role: 'machine',
  scriptId: id,
  machines: ['tractor-1'],
  language: 'python',
  code,
  fields: [],
  ...extra,
})
const helper = (name, code, extra) => ({
  name,
  helper: true,
  language: 'python',
  code,
  fields: [],
  ...extra,
})
const file = (name, code, extra) => ({ name, language: 'python', code, fields: [], ...extra })
const share = (farm, programs, source) =>
  shareInput(
    farm,
    programs,
    { code: source.code, language: source.language, name: source.name },
    source,
  )
async function roundTrip(input) {
  const link = await encodeScriptShareToken(input)
  assert.ok(link.startsWith('2.'))
  const parsed = await decodeScriptShareToken(link)
  assert.ok(parsed.ok, parsed.message)
  assert.deepEqual(parsed.script.bundle, input.bundle)
  return parsed.script
}
const saved = (farm, programs, extra) => ({
  name: 'Clover',
  createdAt: 1,
  lastPlayedAt: 2,
  progress: {
    farm,
    fieldId: 0,
    language: 'python',
    code: '',
    programs,
    speed: 5,
    follow: true,
    ...extra,
  },
})
const reload = (save) => parseFarm(JSON.stringify(save))

test('the default starter travels with its job and runs on another farm', async () => {
  for (const language of ['python', 'typescript']) {
    const farm = newGame()
    const sender = freshScripts(farm, language)
    const shared = await roundTrip(
      shareInput(farm, sender.programs, { code: sender.editor.code, language }),
    )
    const [root, dep] = shared.bundle.scripts
    assert.equal(root.name, 'Shared script')
    assert.equal(dep.role, 'machine')
    assert.equal(dep.kind, 'tractor')

    const other = newGame()
    const receiver = freshScripts(other, language)
    // The old single-file link fails here.
    assert.throws(
      () => run(other, { code: sender.editor.code, language }, receiver.programs),
      /No machine script with ID/,
    )
    const result = importBundle(receiver.programs, shared.bundle, 'Shared script', { farm: other })
    const [caller, copy] = result.added
    assert.equal(copy.name, 'Whole field copy')
    assert.notEqual(copy.scriptId, sender.programs[0].scriptId)
    assert.deepEqual(copy.machines, ['tractor-1'])
    assert.ok(caller.code.includes(copy.scriptId))
    assert.deepEqual(ran(run(other, caller, result.programs)), ['Whole field copy'])
    reload(saved(other, result.programs))
  }
})

test('a field plan round-trips through a file, unscheduled, with fresh IDs and resolved clashes', async () => {
  const farm = newGame()
  const { programs } = wheatRotation(farm, [], 0, 'typescript', true)
  const plan = programs.at(-1)
  plan.draft = 'unsaved('
  const filename = exportFilename(plan, programs)
  assert.equal(filename, 'north-rotation.acreos.json')
  const text = serializeBundle(plan, { farm, programs })
  assert.doesNotMatch(text, /unsaved|"fields"/)
  const draft = await readProgramFile(new File([text], filename))
  const target = { farm, fieldId: 0 }
  const name = suggestBundleName(programs, draft.bundle)
  assert.equal(name, 'North rotation copy')
  const result = importProgram(programs, draft, name, target)
  const added = result.programs.slice(programs.length)
  assert.equal(added.length, 5)
  assert.equal(added[0].role, 'field')
  assert.ok(added.every((p) => !p.fields.length && !p.enabled && p.draft === undefined))
  for (const copy of added.slice(1)) {
    const original = programs.find((p) => p.name + ' copy' === copy.name)
    assert.ok(original)
    assert.notEqual(copy.scriptId, original.scriptId)
    assert.deepEqual(copy.machines, original.machines)
    assert.ok(added[0].code.includes(copy.scriptId))
    assert.ok(!added[0].code.includes(original.scriptId))
  }
  assert.ok(ran(run(farm, added[0], result.programs)).includes('Cultivate copy'))
  reload(saved(farm, result.programs))
  assert.match(planBundle(programs, draft.bundle, target).notes.join(), /Parking spot/)
})

test('single jobs and farm plans keep their role and arrive unscheduled', async () => {
  const farm = newGame()
  const reaper = job('Reap', '#AAAAAA', 'print(harvester.spot)', { machines: ['harvester-grain'] })
  const boss = file('Boss', 'print(1)', { role: 'farm', enabled: true })
  const programs = [reaper, boss]
  const one = await roundTrip(share(farm, programs, reaper))
  assert.deepEqual(importBundle([], one.bundle, 'Reap', { farm }).program.machines, [
    'harvester-grain',
  ])
  const two = await roundTrip(share(farm, programs, boss))
  const imported = importBundle(programs, two.bundle, 'Boss 2', { farm })
  assert.deepEqual(imported.program, {
    name: 'Boss 2',
    fields: [],
    code: 'print(1)',
    language: 'python',
    role: 'farm',
  })
  assert.match(planBundle([], two.bundle, { farm }).notes.join(), /farm plan/)

  const unknown = job('Idle', '#BBBBBB', 'print(1)', { machines: [] })
  const three = await roundTrip(share(farm, [unknown], unknown))
  assert.deepEqual(importBundle([], three.bundle, 'Idle', { farm }).program.machines, [])
})

test('helpers, calls by name and stored IDs are followed and rewritten', async () => {
  const farm = initial()
  const programs = [
    file(
      'Main',
      'use("Outer")\n# machines.tractor().run("Unused")\ngo()\npick = "#CCCCCC"\nmachines.tractor().run(pick)',
    ),
    helper('Outer', 'use("Inner")\ndef go():\n    machines.tractor().run(\'Sow\')'),
    helper('Inner', 'x = 1'),
    job('Sow', '#BBBBBB', 'use("Tools")\nprint(tool_count)', { language: 'typescript' }),
    helper('Tools', 'const tool_count = 2;', { language: 'typescript' }),
    job('Reap', '#CCCCCC'),
    job('Unused', '#DDDDDD'),
  ]
  const shared = await roundTrip(share(farm, programs, programs[0]))
  assert.deepEqual(shared.bundle.scripts.map((s) => s.name).sort(), [
    'Inner',
    'Main',
    'Outer',
    'Reap',
    'Sow',
    'Tools',
  ])
  const existing = [helper('Inner', 'x = 99'), file('Inner copy', 'pass')]
  const { added, programs: all } = importBundle(existing, shared.bundle, 'Mine', { farm })
  const get = (name) => added.find((p) => p.name === name)
  assert.ok(get('Outer').code.includes('use("Inner copy 2")'))
  assert.ok(get('Outer').code.includes(get('Sow').scriptId))
  assert.ok(get('Mine').code.includes(get('Reap').scriptId))
  assert.ok(get('Tools').helper && get('Inner copy 2').helper)
  assert.ok(!get('Mine').helper)
  const loaded = withHelpers(get('Mine').code, false, 'python', all)
  assert.ok(loaded.uses('Inner copy 2') && !loaded.uses('Inner'))
  run(farm, get('Mine'), all)
})

test('imported helpers and jobs never answer calls already on the receiving farm', () => {
  const farm = initial()
  const programs = [
    file('Main', 'use("Utils")\nmachines.tractor().run("Sow")'),
    helper('Utils', 'x = 1'),
    job('Sow', '#BBBBBB'),
  ]
  const bundle = share(farm, programs, programs[0]).bundle
  const existing = [file('Daily', 'machines.tractor().run("Sow")', { role: 'field', fields: [0] })]
  const target = { farm, drafts: ['use("Utils")\nbroken('] }
  const { added } = importBundle(existing, bundle, 'Main', target)
  assert.deepEqual(
    added.map((p) => p.name),
    ['Main', 'Utils copy', 'Sow copy'],
  )

  // A helper shared by itself stays a plain script with Helper off.
  assert.equal(share(farm, programs, programs[1]).bundle, undefined)

  const alone = share(farm, programs, programs[2]).bundle
  assert.equal(suggestBundleName(existing, alone), 'Sow copy')
  assert.throws(() => importBundle(existing, alone, 'Sow', { farm }), /already refers/)

  // Calls the bundle leaves open are pointed out.
  const open = readBundle(
    wrap({ name: 'P', language: 'python', role: 'field', code: 'machines.tractor().run("Sow")' }),
  )
  assert.match(planBundle(programs, open, { farm }).warnings.join(), /“Sow”/)
})

test('machine references move to a compatible machine on the receiving field', async () => {
  const big = purchase(
    {
      ...initial(),
      ownedHarvesters: ['grain', 'carrot'],
      served: ['bakery', 'stand'],
      balance: 5000,
    },
    0,
    'field',
  )
  const programs = [
    file(
      'Main',
      'driver = machines.tractor("tractor-2")\ndriver.run("#BBBBBB")\nmachines.harvester("carrot").run("#CCCCCC")',
    ),
    job('Sow', '#BBBBBB', 'print(1)', { machines: ['tractor-2'] }),
    job('Reap', '#CCCCCC', 'print(2)', { machines: ['harvester-carrot'] }),
  ]
  const { bundle } = await roundTrip(share(big, programs, programs[0]))
  const small = initial()
  const result = importBundle([], bundle, 'Main', { farm: small })
  assert.match(result.program.code, /machines\.tractor\("tractor-1"\)/)
  assert.match(result.program.code, /machines\.harvester\("harvester-grain"\)/)
  run(small, result.program, result.programs)

  const kept = importBundle([], bundle, 'Main', { farm: big, fieldId: 1 })
  assert.match(kept.program.code, /"tractor-2"/)
  assert.match(kept.program.code, /"carrot"/)
  run(big, kept.program, kept.programs, { fieldId: 1 })

  // A custom machine name falls back on the machine the job was linked to.
  const custom = file('Custom', 'machines.harvester("Red").run("#CCCCCC")')
  const named = share(big, [custom, ...programs], custom).bundle
  const moved = importBundle([], named, 'Custom', { farm: big })
  assert.deepEqual(moved.added[1].machines, ['harvester-carrot'])
  assert.match(moved.program.code, /"harvester-carrot"/)
})

test('plain scripts and old links keep the v1 format', async () => {
  const farm = newGame()
  const plain = file('Plain', '# use("Utils")\nprint("machines.tractor().run(\'Sow\')")')
  const programs = [plain, helper('Utils', 'x = 1'), job('Sow', '#BBBBBB')]
  const input = share(farm, programs, plain)
  assert.equal(input.bundle, undefined)
  assert.ok((await encodeScriptShareToken(input)).startsWith('1.'))
  assert.equal(exportFilename(plain, programs), 'plain.py')
  assert.equal(serializeBundle(plain, { farm, programs }), undefined)

  const old = await decodeScriptShareToken(token('1', { l: 'python', c: 'print(1)', n: 'Old' }))
  assert.deepEqual(old, { ok: true, script: { language: 'python', code: 'print(1)', name: 'Old' } })
  assert.deepEqual(importProgram([], old.script, 'Old', { farm }).program, file('Old', 'print(1)'))
})

test('bundles can be added to saved farms and to the demo', () => {
  const farm = newGame()
  const sender = freshScripts(farm)
  const shared = shareInput(farm, sender.programs, { code: sender.editor.code, language: 'python' })
  const fresh = { name: 'New', createdAt: 1, lastPlayedAt: 1 }
  const { progress, target } = saveTarget(fresh)
  const name = suggestSharedName(progress.programs, shared, target.drafts)
  const added = reload(addSharedScriptToSave(fresh, shared, name).save).progress
  assert.deepEqual(
    added.programs.map((p) => p.name),
    ['Whole field', 'Shared script', 'Whole field copy'],
  )

  const existing = saved(farm, sender.programs, { code: sender.editor.code })
  const next = reload(addSharedScriptToSave(existing, shared, 'Copy').save).progress
  assert.equal(next.code, sender.editor.code)
  assert.equal(next.programs.length, 3)

  const demo = addBundleToDemo(demoProgress(), shared.bundle)
  const root = demo.programs.find((p) => p.name === demo.activeFile)
  const copy = demo.programs.at(-1)
  assert.deepEqual(copy.machines, ['tractor-' + ((demo.fieldId ?? 0) + 1)])
  assert.ok(root.code.includes(copy.scriptId))
  assert.ok(root.code.includes(copy.machines[0]))

  const full = Array.from({ length: MAX_PROGRAMS - 1 }, (_, i) => file('S' + i, 'pass'))
  assert.throws(() => importBundle(full, shared.bundle, 'X', { farm }), /Not enough room for 2/)
})

test('malicious and malformed bundles are rejected in links and files', async () => {
  const root = {
    name: 'Main',
    language: 'python',
    code: 'use("H")\nmachines.tractor().run("#BBBBBB")',
  }
  const h = { name: 'H', language: 'python', code: 'x = 1', helper: true }
  const j = {
    name: 'J',
    language: 'python',
    code: 'print(1)',
    role: 'machine',
    id: '#BBBBBB',
    kind: 'tractor',
  }
  assert.ok((await decodeScriptShareToken(token('2', wrap(root, h, j)))).ok)

  const bad = [
    [],
    { l: 'python', c: 'print(1)' },
    { ...wrap(root, h, j), version: 2 },
    { ...wrap(root, h, j), format: 'other' },
    { ...wrap(root, h, j), extra: 1 },
    JSON.parse('{"__proto__":{"x":1},"format":"acreos-scripts","version":1,"scripts":[]}'),
    wrap(),
    wrap({ name: 'Plain', language: 'python', code: 'pass' }),
    wrap(root, h, j, { ...h, name: 'Smuggled' }),
    wrap(root, h, j, { ...j, name: 'Smuggled', id: '#CCCCCC' }),
    wrap({ ...root, helper: true }, h, j),
    wrap({ ...root, fields: [0] }, h, j),
    wrap({ ...root, role: 'farm', enabled: true }, h),
    wrap(root, { ...h, draft: 'x' }, j),
    wrap(root, { ...h, helper: false }, j),
    wrap(root, { ...h, language: 'typescript', code: 'let x = 1;' }, j),
    wrap(root, { ...h, role: 'field', helper: undefined }, j),
    wrap(root, h, { ...j, id: 'nope' }),
    wrap(root, h, { ...j, kind: 'drone' }),
    wrap(root, h, { ...j, machines: ['harvester-grain'] }),
    wrap(root, h, { ...j, machines: ['tractor-1', 'tractor-1'] }),
    wrap(root, h, { ...j, kind: 'harvester', machines: ['harvester-constructor'] }),
    wrap(root, h, { ...j, name: 'H' }),
    wrap(root, h, { ...j, name: '#CCCCCC' }),
    wrap(root, h, { ...j, name: 'x'.repeat(41) }),
    wrap(root, h, { ...j, name: 'evil\u202Egnp' }),
    wrap(root, h, { ...j, name: ' J' }),
    wrap(root, h, { ...j, code: 'print(1)\0' }),
    wrap(root, h, { ...j, code: 42 }),
    wrap(root, h, { ...j, code: 'import os' }),
    wrap(root, h, { ...j, code: 'farm.wait(1)' }),
    wrap(root, { ...h, code: 'use("H")' }, j),
    wrap(root, { ...h, code: 'use("I")' }, { ...h, name: 'I', code: 'use("H")' }, j),
    wrap({ ...root, role: 'field' }, { ...h, code: 'farm.wait(1)' }, j),
  ]
  for (const payload of bad) {
    const label = JSON.stringify(payload).slice(0, 200)
    const parsed = await decodeScriptShareToken(token('2', payload))
    assert.equal(parsed.ok, false, label)
    assert.equal(parsed.kind, 'damaged', label)
    assert.throws(() => parseProgramFile('x.acreos.json', JSON.stringify(payload)), label)
  }
  assert.throws(() => parseProgramFile('x.acreos.json', '{nope'), /damaged/)
  assert.equal((await decodeScriptShareToken(token('2', {}))).message, DAMAGED_SHARE_LINK_ERROR)

  const many = wrap(...Array.from({ length: MAX_BUNDLE_FILES + 1 }, () => h))
  const long = wrap(root, { ...h, code: '#' + 'a'.repeat(MAX_CODE) }, j)
  const heavy = wrap(
    { ...root },
    ...Array.from({ length: 5 }, (_, i) => ({
      ...h,
      name: 'H' + i,
      code: '#' + 'a'.repeat(11000),
    })),
  )
  for (const payload of [many, long, heavy, { pad: 'a'.repeat(MAX_BUNDLE_BYTES) }]) {
    assert.equal((await decodeScriptShareToken(token('2', payload, 'z'))).kind, 'too-long')
    assert.throws(() => parseProgramFile('x.acreos.json', JSON.stringify(payload)))
  }
  await assert.rejects(
    readProgramFile({
      name: 'big.acreos.json',
      size: MAX_BUNDLE_BYTES + 1,
      text: () => assert.fail('must not read'),
    }),
    /up to 20 scripts/,
  )
})

test('sharing refuses broken drafts and oversized bundles, and cleans odd saved names', () => {
  const farm = initial()
  const programs = [helper('Utils', 'x = 1')]
  assert.throws(
    () => shareInput(farm, programs, { code: 'use("Utils")\nif', language: 'python' }),
    /Python syntax/,
  )
  const jobs = Array.from({ length: MAX_BUNDLE_FILES }, (_, i) => job('J' + i, undefined))
  const code = jobs.map((j) => `machines.tractor().run("${j.name}")`).join('\n')
  assert.throws(() => collectBundle(farm, jobs, { code, language: 'python' }), /up to 20/)

  const odd = [helper('Odd\u0007', 'machines.tractor().run("J\\u0007")'), job('J\u0007', undefined)]
  const bundle = collectBundle(farm, odd, { code: 'use("Odd\\u0007")', language: 'python' })
  assert.deepEqual(
    bundle.scripts.map((s) => s.name),
    ['Shared script', 'Odd', 'J'],
  )
})

test('an unnamed draft yields its default name and helper cycles are reported', () => {
  const farm = initial()
  const programs = [job('Shared script', '#BBBBBB'), helper('A', 'x = 1'), helper('B', 'use("A")')]
  const code = 'machines.tractor().run("#BBBBBB")'
  const bundle = collectBundle(farm, programs, { code, language: 'python' })
  assert.deepEqual(
    bundle.scripts.map((s) => s.name),
    ['Shared script copy', 'Shared script'],
  )
  for (const draft of ['use("A")', 'use("B")'])
    assert.throws(
      () => collectBundle(farm, programs, { code: draft, language: 'python', file: programs[1] }),
      /Circular helper reference/,
    )
})

test('every review screen lists the included files', async () => {
  const vite = await createServer({
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    cacheDir: 'node_modules/.vite-test-bundle',
    optimizeDeps: { noDiscovery: true },
    resolve: { tsconfigPaths: true },
    server: { middlewareMode: true, hmr: false, ws: false },
  })
  try {
    const dialogs = await vite.ssrLoadModule('/src/game/SharedScriptDialog.tsx')
    const farm = newGame()
    const programs = [
      file('Main', 'use("<b>H</b>")\nmachines.tractor().run("#BBBBBB")', { role: 'field' }),
      helper('<b>H</b>', 'x = 1'),
      job('Sow', '#BBBBBB'),
    ]
    const incoming = { ok: true, script: await roundTrip(share(farm, programs, programs[0])) }
    const noop = () => {}
    const html = (component, props) =>
      renderToStaticMarkup(createElement(component, { incoming, onClose: noop, ...props }))
    const game = html(dialogs.GameSharedScriptDialog, {
      programs,
      target: { farm },
      busy: false,
      onSaveProgram: noop,
      onLoadEditor: noop,
    })
    assert.match(game, /3 included scripts/)
    assert.match(game, /Sow.*Sow copy/)
    assert.match(game, /Field plan.*Not scheduled/)
    assert.match(game, /Tractor script.*Linked to/)
    assert.match(game, /Helper on/)
    assert.match(game, /Add 3 scripts/)
    assert.doesNotMatch(game, /Load into editor|<b>H<\/b>/)

    const title = html(dialogs.TitleSharedScriptDialog, {
      store: new FarmStore(),
      saves: [{ slot: 'sprout', farm: saved(farm, []) }],
      onSaved: noop,
      onOpenFarm: noop,
      onTryDemo: noop,
    })
    assert.match(title, /Code for Sow/)
    assert.match(title, /Add 3 scripts/)
    assert.match(title, /Open in demo editor/)

    const practice = html(dialogs.PracticeSharedScriptDialog, {
      lessonTitle: 'Lesson',
      busy: false,
      onLoadEditor: noop,
    })
    const list = html(dialogs.ChallengeListSharedScriptDialog, {
      options: [{ id: 'a', title: 'A' }],
      onOpenChallenge: noop,
    })
    for (const screen of [practice, list]) {
      assert.match(screen, /this editor takes one/)
      assert.match(screen, /<option[^>]*>Sow · Tractor script/)
    }
  } finally {
    await vite.close()
  }
})
