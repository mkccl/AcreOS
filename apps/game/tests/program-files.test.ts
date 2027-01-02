import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

import {
  initial,
  MAX_CODE,
  MAX_NAME,
  MAX_PROGRAMS,
  purchase,
  type Program,
} from '../src/game/farm.ts'
import { visitScript, lastVisited, reconcileTabs } from '../src/game/openScripts.ts'
import { machines } from '../src/game/machines.ts'
import { prepare } from '../src/game/prepare.ts'
import {
  detectProgramLanguage,
  downloadProgram,
  FULL_LIBRARY_IMPORT_ERROR,
  importProgram,
  MAX_PROGRAM_FILE_BYTES,
  parseProgramFile,
  programFilename,
  programFileTypes,
  readProgramFile,
  suggestImportName,
} from '../src/game/programFiles.ts'
import { validateProgramName } from '../src/game/programLibrary.ts'
import { readFarm, writeFarm, type Farm } from '../src/lib/saves.ts'

const slots = ['sprout', 'carrot', 'wheat']

const storage = new Map<string, string>()

beforeEach(() => {
  storage.clear()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  })
})

function makeFile(name: string, content: string, size?: number) {
  const bytes = new TextEncoder().encode(content)
  return {
    name,
    size: size ?? bytes.byteLength,
    text: async () => content,
  }
}

test('detectProgramLanguage maps .py and .ts case-insensitively and rejects other extensions', () => {
  assert.equal(detectProgramLanguage('wheat-morning.py'), 'python')
  assert.equal(detectProgramLanguage('DAILY.PY'), 'python')
  assert.equal(detectProgramLanguage('C:\\scripts\\East_Pass.Ts'), 'typescript')
  assert.equal(detectProgramLanguage('/tmp/routines/harvest.ts'), 'typescript')
  assert.equal(detectProgramLanguage('.py'), 'python')
  assert.equal(detectProgramLanguage('.ts'), 'typescript')

  for (const invalid of [
    '',
    'routine',
    'acreos-farm.json',
    'farm.js',
    'notes.txt',
    'routine.py.txt',
    'routine.ts.bak',
  ]) {
    assert.equal(detectProgramLanguage(invalid), null, invalid)
  }
})

test('programFilename builds safe, recognisable .py and .ts filenames', () => {
  assert.equal(programFilename({ name: 'Wheat morning', language: 'python' }), 'wheat-morning.py')
  assert.equal(programFilename({ name: 'Carrot pass', language: 'typescript' }), 'carrot-pass.ts')
  // Legacy saved programs omit language and default to Python.
  assert.equal(programFilename({ name: 'Legacy spare' }), 'legacy-spare.py')
  assert.equal(programFilename({ name: '../Große Wiese/' }), 'große-wiese.py')
  assert.equal(programFilename({ name: '🌾🚜', language: 'typescript' }), 'routine.ts')
  assert.equal(programFilename({ name: 'CON', language: 'python' }), 'con-routine.py')
  assert.equal(programFilename({ name: 'nul', language: 'typescript' }), 'nul-routine.ts')
})

test('suggestImportName derives clean unique names within MAX_NAME across collisions and long stems', () => {
  assert.equal(suggestImportName([], 'wheat-morning.py'), 'Wheat morning')
  assert.equal(suggestImportName([], 'C:\\farm\\daily_pass.ts'), 'Daily pass')
  assert.equal(suggestImportName([], 'SouthFieldTS.ts'), 'SouthFieldTS')
  assert.equal(suggestImportName([], 'A84_harvest.py'), 'A84 harvest')
  assert.equal(suggestImportName([], '.py'), 'Imported script')
  assert.equal(suggestImportName([], '---.ts'), 'Imported script')

  const existing: Program[] = [
    {
      name: 'Wheat morning',
      fields: [0],
      code: 'print(farm.day)',
      language: 'python',
    },
  ]
  assert.equal(suggestImportName(existing, 'wheat-morning.py'), 'Wheat morning copy')
  const withCopy: Program[] = [
    ...existing,
    {
      name: 'Wheat morning copy',
      fields: [],
      code: 'print(farm.day)',
      language: 'python',
    },
  ]
  assert.equal(suggestImportName(withCopy, 'wheat-morning.py'), 'Wheat morning copy 2')

  // Long filenames clip cleanly without splitting surrogate pairs or overflowing MAX_NAME.
  const emojiStem = 'x'.repeat(MAX_NAME - 1) + '🚜'
  const clipped = suggestImportName([], emojiStem + '.py')
  assert.ok(clipped.length <= MAX_NAME)
  assert.equal(clipped, clipped.trim())
  assert.ok(!/[\uD800-\uDBFF]$/.test(clipped))
  assert.equal(validateProgramName([], clipped), clipped)

  const longCollision = suggestImportName(
    [{ name: clipped, fields: [], code: 'print(1)', language: 'python' }],
    emojiStem + '.py',
  )
  assert.ok(longCollision.length <= MAX_NAME)
  assert.notEqual(longCollision, clipped)
  assert.equal(
    validateProgramName([{ name: clipped, fields: [], code: 'print(1)' }], longCollision),
    longCollision,
  )
})

test('readProgramFile validates extension, size, readability, encoding, and syntax without running code', async () => {
  // Wrong extension is rejected before reading.
  await assert.rejects(
    readProgramFile({
      name: 'backup.json',
      size: 12,
      text: () => assert.fail('must not read wrong extension'),
    }),
    /\.py or \.ts/,
  )

  // Empty 0-byte file is rejected before reading.
  await assert.rejects(
    readProgramFile({
      name: 'empty.py',
      size: 0,
      text: () => assert.fail('must not read empty file'),
    }),
    /empty/i,
  )

  // Huge file is rejected before reading into memory.
  await assert.rejects(
    readProgramFile({
      name: 'huge.ts',
      size: MAX_PROGRAM_FILE_BYTES + 1,
      text: () => assert.fail('must not read oversized file'),
    }),
    /too large|12,000/,
  )

  // Unreadable file surfaces a friendly retry error.
  await assert.rejects(
    readProgramFile({
      name: 'missing.py',
      size: 16,
      text: () => Promise.reject(new Error('NotReadableError')),
    }),
    /try again/,
  )

  // Whitespace-only and BOM-only files fail cleanly.
  await assert.rejects(readProgramFile(makeFile('blank.py', '   \r\n\t  ')), /empty/i)
  await assert.rejects(readProgramFile(makeFile('bom.ts', '\uFEFF  ')), /empty/i)

  // Binary data renamed to .py fails cleanly.
  await assert.rejects(readProgramFile(makeFile('binary.py', 'print(1)\0\x01')), /plain text/)

  // Scripts exceeding MAX_CODE characters fail with the existing 12,000 character rule.
  await assert.rejects(readProgramFile(makeFile('long.py', '#' + 'a'.repeat(MAX_CODE))), /12,000/)

  // Multi-byte UTF-8 scripts up to MAX_CODE UTF-16 units pass the byte check and parse cleanly.
  const utf8Comment = '# ' + '🌾'.repeat(200) + '\nprint(farm.day)'
  const utf8Draft = await readProgramFile(makeFile('unicode.py', utf8Comment))
  assert.equal(utf8Draft.language, 'python')
  assert.equal(utf8Draft.code, utf8Comment)

  // BOM and CRLF line endings normalize cleanly.
  const windowsDraft = await readProgramFile(
    makeFile('morning.ts', '\uFEFFconst d = farm.day;\r\nconsole.log(d);\r\n'),
  )
  assert.equal(windowsDraft.language, 'typescript')
  assert.equal(windowsDraft.code, 'const d = farm.day;\nconsole.log(d);\n')

  // Syntax errors, disallowed imports/system calls, and cross-language mismatches are rejected.
  assert.throws(() => parseProgramFile('broken.py', 'def oops(:'), /Python syntax/)
  assert.throws(
    () => parseProgramFile('sys.py', 'import os\nprint(1)'),
    /Imports and system access/,
  )
  assert.throws(() => parseProgramFile('broken.ts', 'for ('), /TypeScript syntax/)
  assert.throws(
    () => parseProgramFile('mod.ts', 'export const x = 1;'),
    /without imports or exports/,
  )
  assert.throws(
    () => parseProgramFile('wrong-ext.ts', 'for row in field.rows:\n    print(row)'),
    /TypeScript syntax/,
  )
  assert.throws(
    () => parseProgramFile('wrong-ext.py', 'for (const row of field.rows) { console.log(row); }'),
    /Python syntax/,
  )

  // Unassigned imports may use farm.wait(); assigning to a morning schedule still rejects it.
  const waitDraft = await readProgramFile(makeFile('multi-day.py', 'farm.wait(1)\nprint(farm.day)'))
  assert.equal(waitDraft.language, 'python')
  assert.throws(() => prepare(waitDraft.code, true, waitDraft.language), /farm\.wait\(\)/)
})

test('importProgram adds an unassigned script, enforces limits and names, and works on empty libraries', () => {
  // Works on an empty library.
  const first = importProgram(
    [],
    { language: 'python', code: 'print(farm.day)' },
    '  Morning scout  ',
  )
  assert.deepEqual(first.program, {
    name: 'Morning scout',
    fields: [],
    code: 'print(farm.day)',
    language: 'python',
  })
  assert.equal(first.programs.length, 1)
  assert.match(first.message, /Morning scout imported \(Python\)/)

  // Rejects duplicate, blank, and too-long names without mutating existing entries.
  assert.throws(
    () =>
      importProgram(
        first.programs,
        { language: 'typescript', code: 'console.log(1);' },
        'Morning scout',
      ),
    /taken/,
  )
  assert.throws(
    () => importProgram(first.programs, { language: 'typescript', code: 'console.log(1);' }, '   '),
    /Name this script first/,
  )
  assert.throws(
    () =>
      importProgram(
        first.programs,
        { language: 'typescript', code: 'console.log(1);' },
        'a'.repeat(MAX_NAME + 1),
      ),
    new RegExp(String(MAX_NAME)),
  )

  // Enforces MAX_PROGRAMS capacity.
  const full: Program[] = Array.from({ length: MAX_PROGRAMS }, (_, i) => ({
    name: `Routine ${i + 1}`,
    fields: [],
    code: 'print(farm.day)',
    language: 'python',
  }))
  assert.throws(
    () => importProgram(full, { language: 'typescript', code: 'console.log(1);' }, 'Extra'),
    new RegExp(FULL_LIBRARY_IMPORT_ERROR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
  )
})

test('a single saved script round-trips from one farm to another without touching drafts, schedules or other farm state', async () => {
  const [slotA, slotB] = slots
  const farmAGame = purchase(
    { ...initial(), balance: 5000, deliveries: 2, served: ['bakery', 'stand'] },
    0,
    'field',
  )
  const sourceProgram: Program = {
    name: 'East carrots',
    fields: [1],
    code: 'const rows = field.rows;\nconsole.log(rows.length);',
    language: 'typescript',
  }
  const farmA: Farm = {
    name: 'Hawthorn',
    createdAt: 100,
    lastPlayedAt: 200,
    progress: {
      farm: farmAGame,
      fieldId: 1,
      language: 'typescript',
      code: 'console.log("farm A draft")',
      programs: [sourceProgram],
      speed: 5,
      follow: true,
    },
  }
  const farmB: Farm = {
    name: 'Meadow',
    createdAt: 300,
    lastPlayedAt: 400,
    progress: {
      farm: initial(),
      fieldId: 0,
      language: 'python',
      code: '# my active python draft',
      backup: '# previous draft',
      otherDrafts: { typescript: { code: '// untouched ts draft' } },
      programs: [
        {
          name: 'Existing daily',
          fields: [0],
          code: 'print(farm.day)',
          language: 'python',
        },
      ],
      speed: 2,
      follow: false,
    },
  }
  writeFarm(slotA, null, farmA)
  writeFarm(slotB, null, farmB)

  // Export one saved script from Farm A as a plain .ts file.
  const filename = programFilename(sourceProgram)
  assert.equal(filename, 'east-carrots.ts')

  // Import that single file into Farm B.
  const draft = await readProgramFile(makeFile(filename, sourceProgram.code))
  assert.equal(draft.language, 'typescript')
  assert.equal(draft.code, sourceProgram.code)

  const currentB = readFarm(slotB)!
  const suggested = suggestImportName(currentB.progress!.programs!, draft.filename)
  assert.equal(suggested, 'East carrots')

  const imported = importProgram(currentB.progress!.programs!, draft, suggested)
  const nextB: Farm = {
    ...currentB,
    progress: {
      ...currentB.progress!,
      programs: imported.programs,
    },
  }
  writeFarm(slotB, currentB, nextB)

  // Farm A and every unrelated part of Farm B stay completely untouched.
  assert.deepEqual(readFarm(slotA), farmA)
  const savedB = readFarm(slotB)!
  assert.deepEqual(savedB.progress!.farm, farmB.progress!.farm)
  assert.equal(savedB.progress!.language, 'python')
  assert.equal(savedB.progress!.code, '# my active python draft')
  assert.equal(savedB.progress!.backup, '# previous draft')
  assert.deepEqual(savedB.progress!.otherDrafts, {
    typescript: { code: '// untouched ts draft' },
  })
  assert.deepEqual(savedB.progress!.programs, [
    {
      name: 'Existing daily',
      fields: [0],
      code: 'print(farm.day)',
      language: 'python',
    },
    {
      name: 'East carrots',
      fields: [],
      code: sourceProgram.code,
      language: 'typescript',
    },
  ])
})

test('downloadProgram creates a plain script blob with the right filename and schedules URL revocation', async () => {
  const originalCreate = URL.createObjectURL
  const originalRevoke = URL.revokeObjectURL
  const originalDocument = globalThis.document
  const originalSetTimeout = globalThis.setTimeout

  let createdBlob: Blob | undefined
  let revokedUrl: string | undefined
  let timeoutDelay: number | undefined
  let pendingRevoke: (() => void) | undefined
  let clicked = false
  let appended = false
  let removed = false
  const link = {
    href: '',
    download: '',
    rel: '',
    click() {
      clicked = true
    },
    remove() {
      removed = true
    },
  }

  URL.createObjectURL = (blob: Blob) => {
    createdBlob = blob
    return 'blob:test-script'
  }
  URL.revokeObjectURL = (url: string) => {
    revokedUrl = url
  }
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: (tag: string) => {
        assert.equal(tag, 'a')
        return link
      },
      body: {
        append: (node: unknown) => {
          assert.equal(node, link)
          appended = true
        },
      },
    },
  })
  globalThis.setTimeout = ((fn: () => void, ms?: number) => {
    pendingRevoke = fn
    timeoutDelay = ms
    return 0 as unknown as ReturnType<typeof setTimeout>
  }) as typeof setTimeout

  try {
    const filename = downloadProgram({
      name: 'Morning wheat',
      code: 'print(farm.day)\n',
      language: 'python',
    })
    assert.equal(filename, 'morning-wheat.py')
    assert.equal(link.href, 'blob:test-script')
    assert.equal(link.download, 'morning-wheat.py')
    assert.equal(link.rel, 'noopener')
    assert.equal(appended, true)
    assert.equal(clicked, true)
    assert.equal(removed, true)
    assert.ok(createdBlob)
    assert.equal(createdBlob.type, programFileTypes.python.mime.toLowerCase())
    assert.equal(await createdBlob.text(), 'print(farm.day)\n')
    assert.equal(timeoutDelay, 60_000)
    assert.equal(revokedUrl, undefined)
    pendingRevoke?.()
    assert.equal(revokedUrl, 'blob:test-script')
  } finally {
    URL.createObjectURL = originalCreate
    URL.revokeObjectURL = originalRevoke
    globalThis.setTimeout = originalSetTimeout
    if (originalDocument === undefined) {
      delete (globalThis as { document?: Document }).document
    } else {
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        value: originalDocument,
      })
    }
  }
})

const vite = await createServer({
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  cacheDir: 'node_modules/.vite-test',
  optimizeDeps: { noDiscovery: true },
  resolve: { tsconfigPaths: true },
  server: { middlewareMode: true, hmr: false, ws: false },
})
after(() => vite.close())
const { Programs } = await vite.ssrLoadModule('/src/game/Programs.tsx')

test('Programs renders the Saved scripts Import control even when the library is empty and disables it while busy', () => {
  const farm = initial()
  const emptyHtml = renderToStaticMarkup(
    createElement(Programs, {
      farm,
      field: farm.fields[0],
      language: 'python',
      code: 'print(farm.day)',
      programs: [],
      save() {},
      load() {},
      advance() {},
      preview() {},
      busy: false,
    }),
  )
  assert.ok(emptyHtml.includes('Saved scripts'))
  assert.ok(emptyHtml.includes('0 / ' + MAX_PROGRAMS))
  assert.ok(emptyHtml.includes('Import'))
  assert.ok(emptyHtml.includes('accept=".py,.ts,.acreos.json"'))
  assert.ok(emptyHtml.includes('No saved scripts yet.'))

  const busyHtml = renderToStaticMarkup(
    createElement(Programs, {
      farm,
      field: farm.fields[0],
      language: 'python',
      code: 'print(farm.day)',
      programs: [
        {
          name: 'Wheat morning',
          fields: [],
          code: 'print(farm.day)',
          language: 'python',
        },
      ],
      save() {},
      load() {},
      advance() {},
      preview() {},
      busy: true,
    }),
  )
  assert.match(busyHtml, /class="smallButton programImportButton" disabled=""/)
  assert.match(busyHtml, /type="file" accept="\.py,\.ts,\.acreos\.json"[^>]*disabled=""/)
  // Download lives inside the expanded Code section, keeping the collapsed card actions uncluttered.
  assert.ok(!busyHtml.includes('programCodeDownload'))
})

test('Schedules opens files in place and protects drafts from other files', async () => {
  const { ScriptFiles } = await vite.ssrLoadModule('/src/game/ScriptFiles.tsx')
  const farm = initial()
  const active = { name: 'North', fields: [0], code: 'print(1)', draft: '' }
  const props = {
    farm,
    field: farm.fields[0],
    language: 'python',
    code: 'print(42)',
    programs: [active],
    busy: false,
  }
  const legacy = renderToStaticMarkup(createElement(Programs, { ...props, farm: initial() }))
  assert.match(legacy, /aria-label="Load North"/)
  const html = renderToStaticMarkup(createElement(Programs, { ...props, openFile() {} }))
  assert.match(html, /aria-label="Open North"/)
  assert.match(html, /disabled=""[^>]*aria-label="Update North"/)
  const picker = renderToStaticMarkup(
    createElement(ScriptFiles, { ...props, active, locked: true }),
  )
  assert.match(picker, /aria-label="Open script file"[^>]*disabled=""/)
  assert.match(picker, /selected="">● North · Python · North Field/)
  assert.match(picker, /aria-label="Empty\./)
  const status = (draft?: string) =>
    renderToStaticMarkup(createElement(ScriptFiles, { ...props, active: { ...active, draft } }))
  assert.match(status(), /aria-label="Saved\. Edits save automatically/)
  assert.match(status('print('), /aria-label="Needs a fix\. Line 1 · Check Python syntax/)
  assert.doesNotMatch(status('print('), /<button/)
})

test('day-one script library keeps machine routines and plans out of tractor assignments', () => {
  const farm = initial()
  const active: Program = {
    name: 'Sow',
    code: 'print(machine.name)',
    role: 'machine',
    fields: [],
    machines: ['tractor-1'],
  }
  const programs: Program[] = [
    active,
    { name: 'Morning', code: 'print(1)', fields: [] },
    { name: 'Rotation', role: 'field', code: 'print(1)', fields: [] },
    { name: 'Priorities', role: 'farm', enabled: true, code: 'print(1)', fields: [] },
  ]
  const html = renderToStaticMarkup(
    createElement(Programs, {
      farm,
      programs,
      activeFile: active.name,
      field: farm.fields[0],
      code: active.code,
      language: 'python',
      busy: false,
      openFile() {},
      onOpenMachines() {},
      onOpenOperations() {},
    }),
  )
  const schedule = html.match(/<select aria-label="Schedule for North Field".*?<\/select>/)?.[0]
  assert.ok(schedule)
  assert.match(schedule, /Morning/)
  assert.doesNotMatch(schedule, /Sow|Rotation|Priorities/)
  assert.match(html, /aria-label="Open Sow"/)
  assert.match(html, /aria-label="Open Rotation"/)
  assert.match(html, /aria-label="Open Priorities"/)
  assert.match(html, /aria-label="Open Morning"/)
  assert.doesNotMatch(html, /Use Sow as helper|Save &amp; schedule|Update Morning/)
  assert.match(html, /Preview schedule/)
})

test('tabs keep the global caller visible and distinguish the same job on two tractors', async () => {
  const { ScriptTabs } = await vite.ssrLoadModule('/src/game/ScriptTabs.tsx')
  const farm = purchase(
    { ...initial(), balance: 5000, deliveries: 2, served: ['bakery', 'stand'] },
    0,
    'field',
  )
  farm.machineNames = { 'tractor-1': 'North unit', 'tractor-2': 'East unit' }
  const global = visitScript([], 0)
  const north = visitScript(global, 0, 'Sow', 'tractor-1')
  const tabs = visitScript(north, 1, 'Sow', 'tractor-2')
  const html = renderToStaticMarkup(
    createElement(ScriptTabs, {
      tabs,
      active: tabs[2],
      programs: [
        {
          name: 'Sow',
          role: 'machine',
          machines: ['tractor-1', 'tractor-2'],
          fields: [],
          code: 'print(1)',
          draft: 'print(',
        },
        { name: 'Not open', role: 'field', fields: [0], code: 'print(1)' },
      ],
      roster: machines(farm),
      draftLanguage: 'python',
      locked: false,
    }),
  )
  assert.match(html, /farm.py · Global scripts/)
  assert.match(html, /aria-selected="true"[^>]+aria-label="Sow · East unit"/)
  assert.match(html, /aria-selected="false"[^>]+aria-label="Sow · North unit"/)
  assert.match(html, /Close Sow · East unit/)
  assert.match(html, /Needs a fix/)
  assert.doesNotMatch(html, /Not open|Close farm.py/)
})

test('revisiting a tab keeps its position and closing it returns to the last caller', () => {
  const global = visitScript([], 0)
  const plan = visitScript(global, 0, 'Rotation')
  const job = visitScript(plan, 0, 'Sow', 'tractor-1')
  const back = visitScript(job, 0, 'Rotation')
  assert.deepEqual(
    back.map((tab) => tab.name),
    [undefined, 'Rotation', 'Sow'],
  )
  const followed = visitScript(back, 0, 'Sow', 'tractor-1')
  assert.equal(followed.length, 3)
  assert.equal(lastVisited(followed).name, 'Sow')
  assert.equal(lastVisited(followed.slice(0, -1)).name, 'Rotation')
})

test('renaming, unlinking and deleting files keep only valid tab targets', () => {
  const north = visitScript(visitScript([], 0), 0, 'Sow', 'tractor-1')
  const tabs = visitScript(north, 1, 'Sow', 'tractor-2')
  const renamed: Program = {
    name: 'Plant',
    role: 'machine',
    machines: ['tractor-1', 'tractor-2'],
    code: 'print(1)',
    fields: [],
  }
  const updated = reconcileTabs(tabs, [renamed], 'Plant')
  assert.deepEqual(
    updated.map((tab) => tab.name),
    [undefined, 'Plant', 'Plant'],
  )
  const unlinked = reconcileTabs(updated, [{ ...renamed, machines: ['tractor-2'] }])
  assert.deepEqual(
    unlinked.map((tab) => tab.machineId),
    [undefined, 'tractor-2'],
  )
  assert.deepEqual(reconcileTabs(unlinked, []), [tabs[0]])
})

test('the editor lists global drafts or only the jobs of the targeted machine', async () => {
  const { ScriptFiles } = await vite.ssrLoadModule('/src/game/ScriptFiles.tsx')
  const farm = initial()
  const sow = { name: 'Sow', role: 'machine', machines: ['tractor-1'], fields: [], code: '' }
  const programs = [
    sow,
    { ...sow, name: 'Shared', machines: ['tractor-1', 'tractor-2'] },
    { ...sow, name: 'Other', machines: ['tractor-2'] },
    { ...sow, name: 'Harvest', machines: ['harvester-grain'] },
    { name: 'Helper', fields: [], helper: true },
    { name: 'Priorities', fields: [], role: 'farm' },
  ]
  const render = (active?: typeof sow, machineId?: string) =>
    renderToStaticMarkup(
      createElement(ScriptFiles, { farm, programs, language: 'python', active, machineId }),
    )
  const global = render()
  assert.match(global, /farm.py/)
  assert.match(global, /file:Helper/)
  assert.doesNotMatch(global, /file:(Sow|Other|Shared|Harvest)/)
  const tractor = render(sow, 'tractor-1')
  assert.match(tractor, /file:Sow/)
  assert.match(tractor, /file:Shared/)
  assert.doesNotMatch(tractor, /file:(Other|Harvest|Helper|Priorities)|farm.py/)
})

test('a machine without jobs stays selected and offers compatible links in the panel', async () => {
  const { FleetControls, NewFleetScript } = await vite.ssrLoadModule('/src/game/FleetControls.tsx')
  const farm = initial()
  const roster = machines(farm)
  const target = { role: 'machine', machineId: 'tractor-1' }
  const toolbar = renderToStaticMarkup(
    createElement(FleetControls, {
      field: farm.fields[0],
      roster,
      selected: roster[0],
      creating: target,
    }),
  )
  assert.match(toolbar, /value="tractor-1" selected=""/)
  assert.match(toolbar, /Global scripts/)
  assert.doesNotMatch(toolbar, /<button/)
  const form = renderToStaticMarkup(
    createElement(NewFleetScript, {
      farm,
      target,
      inline: true,
      language: 'python',
      code: 'print(1)',
      link() {},
      programs: [
        { name: 'Sow', role: 'machine', machines: [], fields: [], code: 'tractor.park()' },
        {
          name: 'Reap',
          role: 'machine',
          machines: ['harvester-grain'],
          fields: [],
          code: 'print(1)',
        },
      ],
    }),
  )
  assert.match(form, /No scripts linked/)
  assert.match(form, /Link existing script.*Sow/)
  assert.match(form, /Create script/)
  assert.match(form, /Script name/)
  assert.match(form, /Language/)
  assert.match(form, /Start with.*value="" selected="">Blank script.*Cultivate example/)
  assert.doesNotMatch(
    form,
    /Reap|Harvest example|Copy the current editor|Preview code|Run every morning/,
  )
  const global = renderToStaticMarkup(
    createElement(NewFleetScript, {
      farm,
      programs: [],
      target: 'global',
      language: 'python',
      inline: true,
    }),
  )
  assert.match(global, /Script name/)
  assert.doesNotMatch(global, /Start with|Preview code|Run every morning/)
})
