import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initial, plan, purchase } from '../src/game/farm.ts'
import { createPlayer } from '../src/game/playback.ts'

// Drive the real player with a controlled worker reply and animation clock.
function harness(t, farm = initial(), preview = true) {
  const frames = new Map()
  let serial = 0
  let now = 0
  let worker
  const restore = []
  function provide(name, value) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    restore.push(() => {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else delete globalThis[name]
    })
  }
  provide('window', globalThis)
  provide('performance', { now: () => now })
  provide('requestAnimationFrame', (callback) => {
    frames.set(++serial, callback)
    return serial
  })
  provide('cancelAnimationFrame', (id) => frames.delete(id))
  provide(
    'Worker',
    class {
      postMessage(data) {
        worker = this
        this.id = data.id
      }
      terminate() {
        this.terminated = true
      }
    },
  )
  const player = createPlayer()
  const events = { committed: [], pauses: 0, finished: 0, frames }
  const job = player.play({
    language: 'python',
    code: 'print(1)',
    farm,
    fieldId: 0,
    programs: [],
    preview,
    speed: () => 10,
    ready: (clips) => {
      events.clips = clips
    },
    frame: (activities) => {
      events.activities = activities
    },
    commit: (step) => events.committed.push(step),
    stepped: () => events.pauses++,
    done: () => {
      events.finished++
      job.stop()
    },
    fail: (message) => {
      events.error = message
      job.stop()
    },
  })
  t.after(() => {
    job.stop()
    player.dispose()
    for (const reset of restore) reset()
  })
  return {
    job,
    events,
    worker,
    reply: (steps) => worker.onmessage({ data: { id: worker.id, steps } }),
    tick(ms = 100) {
      now += ms
      const callbacks = Array.from(frames.values())
      frames.clear()
      for (const callback of callbacks) callback(now)
    },
  }
}

test('a preview holds a completed plan without a frame, a farm change or a running clock', (t) => {
  const farm = initial()
  const { events, job, reply, tick } = harness(t, farm)
  const tomorrow = plan(farm, 'wait', '1', 1)
  reply([tomorrow])
  assert.equal(events.clips.at(-1).step.state.day, 2)
  assert.equal(events.frames.size, 0)
  tick(60000)
  job.stop()
  tick()
  assert.deepEqual(events.committed, [])
  assert.equal(events.finished, 0)
  assert.deepEqual(farm, initial())
})

test('stepping stops exactly after the trip, then commits the move and work as one action', (t) => {
  const farm = initial()
  const { events, job, reply, tick } = harness(t, farm)
  const drive = plan(farm, 'drive', '', 1)
  const move = plan(drive.state, 'move', 'right', 2)
  const work = plan(move.state, 'work', '0', 3)
  const done = plan(work.state, 'print', 'Done', 4)
  reply([drive, move, work, done])
  assert.equal(events.clips.length, 3)
  job.step()
  for (let i = 0; i < 6; i++) tick(110)
  assert.deepEqual(events.committed, [drive])
  assert.equal(events.activities[0].line, 2)
  assert.equal(events.activities[0].progress, 0)
  assert.equal(events.frames.size, 0)
  job.step()
  tick(45)
  assert.equal(events.activities[0].line, 3)
  tick(110)
  assert.deepEqual(events.committed, [drive, work])
  assert.equal(events.committed.at(-1).state.fields[0].distance, 8)
  assert.equal(events.pauses, 2)
  assert.equal(events.finished, 0)
  job.step()
  tick()
  assert.deepEqual(events.committed, [drive, work, done])
  assert.equal(events.finished, 1)
  assert.equal(events.frames.size, 0)
})

test('pause during an animation preserves partial time and resume clears the step limit', (t) => {
  const farm = initial()
  const { events, job, reply, tick } = harness(t, farm)
  const drive = plan(farm, 'drive', '', 1)
  reply([drive, plan(drive.state, 'print', 'done', 2)])
  job.step()
  tick()
  assert.equal(events.activities[0].progress, 0.25)
  assert.equal(job.pause(), true)
  tick(30000)
  assert.equal(events.frames.size, 0)
  assert.equal(job.pause(), false)
  tick(50)
  assert.equal(events.activities[0].progress, 0.375)
  for (let i = 0; i < 3; i++) tick()
  assert.equal(events.pauses, 0)
  assert.equal(events.finished, 1)
  assert.equal(events.committed.length, 2)
})

test('a simultaneous schedule boundary saves both tractors and skips later work on stop', (t) => {
  const farm = purchase({ ...initial(), served: ['bakery', 'stand'], balance: 5000 }, 0, 'field')
  const { events, job, reply, tick } = harness(t, farm)
  const first = { ...plan(farm, 'drive', '', 1, 0), program: 'A' }
  const second = { ...plan(first.state, 'drive', '', 1, 1), program: 'B' }
  reply([first, second, plan(second.state, 'wait', '1', 2)])
  job.step()
  for (let i = 0; i < 5; i++) tick()
  assert.equal(events.pauses, 1)
  assert.deepEqual(
    events.committed.map((s) => s.field),
    [0, 1],
  )
  assert.deepEqual(
    events.committed.at(-1).state.fields.map((f) => f.last),
    ['entrance', 'entrance'],
  )
  job.stop()
  tick()
  assert.equal(events.committed.at(-1).state.day, 1)
  assert.equal(events.finished, 0)
})

test('cancel during planning terminates the worker and ignores its late response', (t) => {
  const { worker, events, job } = harness(t)
  const receive = worker.onmessage
  job.stop()
  receive({ data: { id: worker.id, steps: [] } })
  assert.equal(worker.terminated, true)
  assert.equal(events.clips, undefined)
  assert.equal(events.frames.size, 0)
})

test('empty plans complete in regular playback', (t) => {
  const { events, reply, tick } = harness(t, initial(), false)
  reply([])
  tick()
  assert.equal(events.finished, 1)
  assert.deepEqual(events.committed, [])
})

test('an empty preview stays open until dismissed', (t) => {
  const { events, job, reply, tick } = harness(t)
  reply([])
  tick()
  assert.deepEqual(events.clips, [])
  assert.equal(events.finished, 0)
  job.stop()
  assert.equal(events.frames.size, 0)
})
