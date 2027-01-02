import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initial } from '../src/game/farm.ts'
import { createBackup, parseBackup, prepareRestore, recoveryBackup } from '../src/lib/backups.ts'
import { FarmAutosave, FarmStore, type SaveStatus } from '../src/lib/farmStore.ts'
import { readMenuSaves } from '../src/lib/saves.ts'

const slots = ['sprout', 'carrot', 'wheat']

const [slot, other] = slots
const farm = { name: 'Meadow', createdAt: 12, lastPlayedAt: 23 }
const progress = { farm: initial(), code: 'farm.wait(1)', speed: 2, follow: true }
const player = {
  email: 'player@example.org',
  session: 'this-login',
  expiresAt: Date.now() + 60000,
  developer: false,
}
const cloud = (developer = false) =>
  new FarmStore({
    player: { ...player, developer },
    saves: [{ slot, revision: 'original', data: JSON.stringify(farm) }],
  })

test('developer actions flush edits first and subsequent autosaves use the new revision', async (t) => {
  const store = cloud(true)
  const autosave = new FarmAutosave(store, slot, farm, () => {})
  autosave.pending = progress
  const updated = { ...progress, farm: { ...progress.farm, balance: 51250 } }
  const calls: unknown[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    assert.equal(new Headers(init.headers).get('X-AcreOS-Session'), player.session)
    const body = JSON.parse(String(init.body))
    calls.push([init.method, body.revision, body.action])
    if (init.method === 'PATCH')
      return Response.json({
        revision: 'edited',
        data: JSON.stringify({ ...farm, progress: updated }),
      })
    return Response.json({ revision: 'saved' })
  })
  assert.deepEqual(await autosave.developerAction('funds'), updated.farm)
  assert.deepEqual(autosave.latest, store.read(slot))
  autosave.pending = { ...updated, speed: 5 }
  assert.equal(await autosave.flush(), true)
  assert.deepEqual(calls, [
    ['PUT', 'original', undefined],
    ['PATCH', 'saved', 'funds'],
    ['PUT', 'edited', undefined],
  ])
})

test('an account reads only its own slots, including with browser storage blocked', async (t) => {
  const store = cloud()
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw Error('Storage unavailable')
    },
  })
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
  assert.equal(readMenuSaves().blocked, true)
  assert.deepEqual(readMenuSaves(store).latest, { slot, farm })
  const backup = parseBackup(createBackup(slot, farm, store.read))
  assert.deepEqual(backup, farm)
  const restored = prepareRestore(backup, false)
  const calls: unknown[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, '/api/account')
    assert.equal(init.method, 'PUT')
    assert.equal(new Headers(init.headers).get('X-AcreOS-Session'), player.session)
    calls.push(JSON.parse(String(init.body)))
    return Response.json({ revision: 'created' })
  })
  await store.write(other, null, restored)
  assert.deepEqual(store.read(other), restored)
  assert.throws(() => store.write(other, null, farm), /Save changed/)
  await store.write(other, restored, null)
  assert.equal(store.read(other), null)
  assert.deepEqual(store.read(slot), farm)
  assert.deepEqual(calls, [
    { slot: other, revision: null, farm: restored },
    { slot: other, revision: 'created', farm: null },
  ])
})

test('a guest saves immediately, even when two snapshots arrive in the same tick', async (t) => {
  const store = new FarmStore()
  const write = t.mock.method(store, 'write', () => {})
  const autosave = new FarmAutosave(store, slot, farm, () => {})
  autosave.pending = progress
  const first = autosave.flush()
  assert.equal(autosave.pending, null)
  const newer = { ...progress, speed: 10 }
  autosave.pending = newer
  const second = autosave.flush()
  assert.equal(autosave.pending, null)
  assert.equal(autosave.latest.progress, newer)
  assert.equal(write.mock.callCount(), 2)
  assert.deepEqual(await Promise.all([first, second]), [true, true])
})

test('an exit waits for the newest progress, sending one cloud write at a time in revision order', async (t) => {
  const store = cloud()
  const events: SaveStatus[] = []
  const autosave = new FarmAutosave(store, slot, farm, (status) => events.push(status))
  const responses: ((value: Response) => void)[] = []
  const writes: unknown[] = []
  t.mock.method(globalThis, 'fetch', (_url: string, init: RequestInit) => {
    const { write, ...body } = JSON.parse(String(init.body))
    assert.equal(write.attempt, 1)
    writes.push(body)
    return new Promise<Response>((resolve) => responses.push(resolve))
  })
  autosave.pending = progress
  const first = autosave.flush()
  autosave.pending = { ...progress, speed: 5 }
  void autosave.flush()
  const latest = { ...progress, speed: 10, code: 'print(3)' }
  autosave.pending = latest
  const exiting = autosave.flush()
  assert.equal(first, exiting)
  assert.equal(responses.length, 1)
  assert.equal(events.at(-1), 'saving')
  responses[0](Response.json({ revision: 'next' }))
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(autosave.pending, latest)
  assert.deepEqual(autosave.latest.progress, progress)
  assert.equal(events.at(-1), 'saving')
  responses[1](Response.json({ revision: 'final' }))
  assert.equal(await exiting, true)
  assert.equal(autosave.pending, null)
  assert.equal(events.at(-1), 'saved')
  assert.deepEqual(store.read(slot), { ...farm, progress: latest })
  assert.deepEqual(writes, [
    { slot, revision: 'original', farm: { ...farm, progress } },
    { slot, revision: 'next', farm: { ...farm, progress: latest } },
  ])
})

test('a failed autosave retains the draft for recovery, and retry uses the last confirmed revision', async (t) => {
  const store = cloud()
  const events: SaveStatus[] = []
  const autosave = new FarmAutosave(store, slot, farm, (status) => events.push(status))
  const statuses = [503, 401, 409, 200]
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    assert.equal(JSON.parse(String(init.body)).revision, 'original')
    return Response.json({ revision: 'success' }, { status: statuses.shift() })
  })
  autosave.pending = progress
  for (const match of [/connection/, /sign-in/, /another tab or device/]) {
    assert.equal(await autosave.flush(), false)
    const result = events.at(-1)
    assert.ok(typeof result === 'object')
    assert.match(result.error, match)
    assert.equal(autosave.pending, progress)
    assert.deepEqual(store.read(slot), farm)
    const backup = recoveryBackup({ ...autosave.latest, progress: autosave.pending })
    assert.deepEqual(parseBackup(backup).progress, progress)
  }
  assert.equal(await autosave.flush(), true)
  assert.equal(autosave.pending, null)
  assert.deepEqual(store.read(slot)?.progress, progress)
})

test('creating a cloud farm moves past a slot another device just took', async (t) => {
  const store = cloud()
  const tried: string[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    if (init.method === 'GET')
      return Response.json({
        player,
        saves: [{ slot: other, revision: 'elsewhere', data: JSON.stringify(farm) }],
      })
    const body = JSON.parse(String(init.body))
    tried.push(body.slot)
    return body.slot === other
      ? Response.json(null, { status: 409 })
      : Response.json({ revision: 'created' })
  })
  assert.equal(await store.create(farm), slots[2])
  assert.deepEqual(tried, [other, slots[2]])
  assert.equal(store.cloudBytes(), 2 * JSON.stringify(farm).length)
  t.mock.method(globalThis, 'fetch', async () => Response.json(null, { status: 413 }))
  await assert.rejects(store.create(farm), /20 MB of cloud storage is full/)
})

test('unreachable saves retry in the background until they succeed or are refused', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const store = cloud()
  const events: SaveStatus[] = []
  const autosave = new FarmAutosave(store, slot, farm, (status) => events.push(status))
  const stop = autosave.keepRetrying()
  let status = 503
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ revision: 'next' }, { status }),
  )
  const wait = async (ms: number) => {
    t.mock.timers.tick(ms)
    await new Promise((resolve) => setImmediate(resolve))
  }
  autosave.pending = progress
  assert.equal(await autosave.flush(), false)
  await wait(1_999)
  assert.equal(fetch.mock.callCount(), 1)
  await wait(1)
  assert.equal(fetch.mock.callCount(), 2)
  await wait(3_999)
  assert.equal(fetch.mock.callCount(), 2)
  status = 200
  await wait(1)
  assert.equal(fetch.mock.callCount(), 3)
  assert.equal(autosave.pending, null)
  assert.deepEqual(
    events.map((e) => (typeof e === 'object' ? 'error' : e)),
    ['saving', 'error', 'error', 'saved'],
  )

  status = 503
  autosave.pending = { ...progress, speed: 5 }
  await autosave.flush()
  status = 409
  autosave.reconnect()
  await wait(0)
  assert.equal(fetch.mock.callCount(), 5)
  autosave.reconnect()
  await wait(60_000)
  assert.equal(fetch.mock.callCount(), 5)

  status = 503
  await autosave.flush()
  stop()
  await wait(60_000)
  assert.equal(fetch.mock.callCount(), 6)
})
