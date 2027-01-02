import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import { initial, purchase } from '../src/game/farm.ts'
import {
  backupFilename,
  backupScripts,
  createBackup,
  MAX_BACKUP_BYTES,
  parseBackup,
  recoveryBackup,
  readBackup,
  restoreBackup,
} from '../src/lib/backups.ts'
import { readFarm, readMenuSaves, writeFarm, type Farm } from '../src/lib/saves.ts'

const slots = ['sprout', 'carrot', 'wheat']

const storage = new Map<string, string>()
const [first, second] = slots
let full = false

const game = purchase(
  { ...initial(), balance: 5000, deliveries: 2, served: ['bakery', 'stand'] },
  0,
  'field',
)
const farm: Farm = {
  name: 'Hawthorn',
  createdAt: 100,
  lastPlayedAt: 200,
  progress: {
    farm: game,
    fieldId: 1,
    language: 'typescript',
    code: 'console.log(1)',
    backup: 'console.log(0)',
    loadedScript: false,
    otherDrafts: { python: { code: 'print(1)', backup: 'print(0)' } },
    programs: [
      { name: 'Morning', code: 'print(farm.day)', fields: [0, 1] },
      { name: 'Spare', code: 'console.log(2)', language: 'typescript', fields: [] },
    ],
    speed: 2,
    follow: false,
  },
}
const wrap = (value: unknown, version: unknown = 1) =>
  JSON.stringify({ format: 'acreos-farm-backup', version, farm: value })

beforeEach(() => {
  storage.clear()
  full = false
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      get length() {
        return storage.size
      },
      key: (index: number) => [...storage.keys()][index] ?? null,
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (full) throw new DOMException('Full', 'QuotaExceededError')
        storage.set(key, value)
      },
      removeItem: (key: string) => storage.delete(key),
    },
  })
})

test('a backup moves every draft, routine, field and progress to a fresh browser', async () => {
  writeFarm(first, null, farm)
  const text = createBackup(first, readFarm(first)!)
  storage.clear()
  const backup = await readBackup(new Blob([text]))
  assert.deepEqual(backup, farm)
  assert.equal(storage.size, 0, 'previewing a backup must not save anything')
  restoreBackup(second, backup, true)
  const restored = readFarm(second)!
  assert.deepEqual(restored.progress, farm.progress)
  assert.equal(restored.createdAt, farm.createdAt)
  assert.equal(readFarm(first), null)
  assert.equal(readMenuSaves().latest?.slot, second)
})

test('a stale tab can recover live edits without overwriting the replacement farm', () => {
  writeFarm(first, null, farm)
  const replacement = { ...farm, name: 'Another tab', lastPlayedAt: 550 }
  writeFarm(first, farm, replacement)
  const edited = { ...farm, progress: { ...farm.progress!, code: 'console.log("Unsaved work")' } }
  assert.throws(() => writeFarm(first, farm, edited), /Save changed/)
  assert.throws(() => createBackup(first, edited), /changed in another tab/)
  full = true
  const recovered = parseBackup(recoveryBackup(edited))
  assert.deepEqual(recovered, edited)
  full = false
  restoreBackup(second, recovered, true)
  assert.deepEqual(readFarm(second)?.progress, edited.progress)
  assert.deepEqual(readFarm(first), replacement)
  assert.throws(() => recoveryBackup({ ...edited, name: '' }), /damaged/)
})

test('a farm that was never played can be backed up and restored', () => {
  const fresh = { name: 'New', createdAt: 1, lastPlayedAt: 1 }
  writeFarm(first, null, fresh)
  const backup = parseBackup(createBackup(first, fresh))
  assert.deepEqual(backup, fresh)
  assert.deepEqual(backupScripts(backup), [])
  restoreBackup(second, backup, false)
  assert.equal(readFarm(second)?.progress, undefined)
})

test('restoring without schedules unassigns imported scripts and keeps their code', () => {
  restoreBackup(first, farm, false)
  const { programs, ...rest } = readFarm(first)!.progress!
  const { programs: original, ...expected } = farm.progress!
  assert.deepEqual(
    programs,
    original!.map((p) => ({ ...p, fields: [] })),
  )
  assert.deepEqual(rest, expected)
  assert.deepEqual(original![0].fields, [0, 1], 'the preview keeps its assignments')
})

test('the preview lists all imported code and names scheduled fields', () => {
  const scripts = backupScripts(farm)
  assert.deepEqual(
    scripts.map((s) => s.code),
    [
      'print(farm.day)',
      'console.log(2)',
      'console.log(1)',
      'console.log(0)',
      'print(1)',
      'print(0)',
    ],
  )
  assert.deepEqual(scripts[0].fields, [game.fields[0].name, game.fields[1].name])
  assert.ok(scripts.slice(1).every((s) => s.fields.length === 0))
})

test('restoring never replaces an occupied or unreadable slot', () => {
  const other = { name: 'Foxglove', createdAt: 1, lastPlayedAt: 1 }
  writeFarm(first, null, other)
  assert.throws(() => restoreBackup(first, farm, false), /Nothing was overwritten/)
  assert.deepEqual(readFarm(first), other)
  const [key] = storage.keys()
  storage.set(key, 'broken')
  assert.throws(() => restoreBackup(first, farm, false), /Couldn’t save/)
  assert.equal(storage.get(key), 'broken')
  restoreBackup(second, farm, false)
  assert.equal(readFarm(second)?.name, 'Hawthorn')
})

test('full storage leaves the slot empty and the restore can be retried', () => {
  full = true
  assert.throws(() => restoreBackup(first, farm, false), /has space/)
  assert.equal(readFarm(first), null)
  full = false
  restoreBackup(first, farm, false)
  assert.equal(readFarm(first)?.name, 'Hawthorn')
})

test('stale tabs cannot export changed saves or write over a restored copy', () => {
  writeFarm(first, null, farm)
  const backup = parseBackup(createBackup(first, farm))
  writeFarm(first, farm, null)
  assert.throws(() => createBackup(first, farm), /changed in another tab/)
  restoreBackup(first, backup, true)
  assert.throws(() => writeFarm(first, farm, { ...farm, name: 'Stale' }), /Save changed/)
  assert.throws(() => createBackup(first, farm), /changed in another tab/)
  assert.equal(readFarm(first)?.name, 'Hawthorn')
})

test('backups of older saves use the existing migration', () => {
  const rows = ['soil', 'tilled', 'growing', 'ripe', 'ripe', 'soil', 'soil', 'soil']
  const old = {
    ...{ rows, day: 14, balance: 2345, harvests: 85, distance: 9720 },
    ...{ turbo: true, tool: 'harvester', last: 5 },
  }
  const progress = { farm: old, code: 'farm.wait(1)', speed: 10, follow: false }
  const migrated = parseBackup(wrap({ ...farm, progress })).progress!
  assert.equal(migrated.farm.day, 14)
  assert.equal(migrated.farm.fields[0].rows[2].crop, 'wheat')
  assert.equal(migrated.code, progress.code)
})

test('oversized files are refused without being read', async () => {
  const file = {
    size: MAX_BACKUP_BYTES + 1,
    text: () => assert.fail('must not read the file'),
  } as unknown as Blob
  await assert.rejects(readBackup(file), /too large/)
  const huge = { ...farm, progress: { ...farm.progress!, code: '#'.repeat(MAX_BACKUP_BYTES) } }
  writeFarm(first, null, huge)
  assert.throws(() => createBackup(first, huge), /5 MB/)
})

test('unreadable, foreign and newer files explain what to do next', async () => {
  const unreadable = { size: 1, text: () => Promise.reject(new Error('gone')) } as unknown as Blob
  await assert.rejects(readBackup(unreadable), /try again/)
  for (const text of ['', '{', 'hello']) assert.throws(() => parseBackup(text), /valid JSON/)
  for (const text of ['null', '[]', '1', '{}', JSON.stringify(farm)])
    assert.throws(() => parseBackup(text), /isn’t an AcreOS backup/)
  assert.throws(() => parseBackup(wrap(farm, 2)), /newer version/)
  for (const version of [0, -1, 1.5, '1', null])
    assert.throws(() => parseBackup(wrap(farm, version)), /damaged/)
})

test('invalid farm fields are refused by the save validation', () => {
  const progress = farm.progress!
  for (const value of [
    undefined,
    null,
    [],
    { ...farm, name: ' ' },
    { ...farm, name: 'a'.repeat(25) },
    { ...farm, createdAt: 'yesterday' },
    { ...farm, progress: null },
    { ...farm, progress: { ...progress, speed: 3 } },
    { ...farm, progress: { ...progress, code: 1 } },
    { ...farm, progress: { ...progress, farm: { ...game, balance: -1 } } },
    { ...farm, progress: { ...progress, programs: [{ name: 'A', code: 'x', fields: [9] }] } },
  ])
    assert.throws(() => parseBackup(wrap(value)), /damaged or incomplete/)
})

test('file names stay safe and recognisable', () => {
  assert.equal(backupFilename(farm), 'acreos-hawthorn-day-1.json')
  assert.equal(
    backupFilename({ ...farm, name: '../Große Wiese/' }),
    'acreos-große-wiese-day-1.json',
  )
  assert.equal(backupFilename({ ...farm, name: '🌾' }), 'acreos-farm-day-1.json')
})

test('farm memory and helpers survive restore with schedules off and invalid memory is refused', () => {
  const saved = structuredClone(farm)
  saved.progress!.farm.memory = { plan: ['wheat', 2, true] }
  saved.progress!.programs![0].helper = true
  restoreBackup(first, parseBackup(wrap(saved)), false)
  const restored = readFarm(first)!.progress!
  assert.deepEqual(restored.farm.memory, saved.progress!.farm.memory)
  assert.equal(restored.programs![0].helper, true)
  assert.deepEqual(restored.programs![0].fields, [])
  saved.progress!.farm.memory = { large: 'x'.repeat(8192) }
  assert.throws(() => parseBackup(wrap(saved)), /damaged/)
})

test('a seeded farm keeps its seed and events through saves and backups, and a broken seed is refused', () => {
  storage.clear()
  const fresh = { name: 'Seeded', createdAt: 100, lastPlayedAt: 100, seed: 'CLOVER', events: 2 }
  writeFarm(first, null, fresh)
  assert.deepEqual(parseBackup(createBackup(first, fresh)), fresh)
  const progress = { ...farm.progress!, programs: [], fieldId: 0, farm: initial('CLOVER', 2) }
  const played = { ...fresh, progress }
  writeFarm(first, fresh, played)
  assert.deepEqual(readFarm(first), played)
  assert.deepEqual(parseBackup(createBackup(first, played)), played)
  for (const seed of ['', 'clover', 'A/B', 7, null]) {
    assert.throws(() => parseBackup(wrap({ ...fresh, seed })), /damaged/)
    assert.throws(
      () =>
        parseBackup(
          wrap({ ...fresh, progress: { ...progress, farm: { ...progress.farm, seed } } }),
        ),
      /damaged/,
    )
  }
})

test('recovery includes unfinished files without publishing them to tractors', () => {
  const progress = {
    ...farm.progress!,
    farm: purchase(game, 0, 'workspace'),
    activeFile: 'Spare',
    programs: farm.progress!.programs!.map((p, i) => ({ ...p, draft: i ? '('.repeat(12001) : '' })),
  }
  const recovered = parseBackup(recoveryBackup({ ...farm, progress }))
  const free = { ...progress, farm: game }
  assert.deepEqual(parseBackup(wrap({ ...farm, progress: free })).progress, free)
  assert.deepEqual(recovered.progress, progress)
  assert.equal(
    backupScripts(recovered).find((s) => s.title === 'Draft · Spare')?.code.length,
    12001,
  )
  restoreBackup(first, recovered, false)
  const restored = readFarm(first)!.progress!
  assert.equal(restored.activeFile, 'Spare')
  assert.deepEqual(restored.programs![0], { ...progress.programs[0], fields: [] })
  for (const invalid of [
    { activeFile: 'Missing' },
    { farm: { ...game, workspace: 1 } },
    { programs: [{ ...progress.programs[1], draft: false }] },
  ]) {
    assert.throws(
      () => parseBackup(wrap({ ...farm, progress: { ...progress, ...invalid } })),
      /damaged/,
    )
  }
})
