import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initial, plan, purchase } from '../src/game/farm.ts'
import { buyMachine, commitMachine, machines, machineView } from '../src/game/machines.ts'
import { accept, emptyStock } from '../src/game/market.ts'
import { createPlayer, scheduleStop } from '../src/game/playback.ts'
import { build, ship } from '../src/game/production.ts'

// Drive the real player with a controlled worker reply and animation clock.
function harness(t, farm = initial(), preview = true, previewMornings = 0, debug = {}) {
  const frames = new Map()
  const requests = []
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
        requests.push(data)
      }
      terminate() {
        this.terminated = true
      }
    },
  )
  const player = createPlayer()
  const events = { committed: [], pauses: 0, finished: 0, frames }
  const job = player.play({
    ...debug,
    language: 'python',
    code: previewMornings ? 'farm.wait(1)' : 'print(1)',
    farm,
    fieldId: 0,
    programs: [],
    preview,
    previewMornings,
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
    requests,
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

test('seven mornings use independent plans, then step and resume without rerunning code', (t) => {
  const farm = { ...initial(), contract: null }
  const { events, job, reply, requests, tick } = harness(t, farm, true, 7)
  let state = farm
  for (let i = 0; i < 7; i++) {
    assert.equal(requests.length, i + 1)
    assert.equal(requests[i].code, 'farm.wait(1)')
    assert.deepEqual(requests[i].farm, state)
    assert.equal(events.clips, undefined)
    const wait = plan(state, 'wait', '1', 1)
    const morning = { ...plan(wait.state, 'print', 'Morning ' + i, 2), program: 'Check' }
    state = morning.state
    reply([wait, morning])
    tick()
    assert.equal(events.committed.length, 0)
  }
  assert.equal(farm.day, 1)
  assert.equal(events.clips.length, 14)
  assert.equal(events.clips.at(-1).step.state.day, 8)
  job.step()
  tick()
  assert.equal(events.committed.length, 1)
  assert.equal(events.committed[0].state.day, 2)
  assert.equal(events.pauses, 1)
  assert.equal(job.pause(), false)
  for (let i = 0; i < 6; i++) tick()
  assert.equal(events.finished, 1)
  assert.deepEqual(events.committed, events.clips.map((clip) => clip.step))
  assert.equal(requests.length, 7)
})

test('a seven-morning preview stops on the last delivery day without missing the order', (t) => {
  const farm = initial()
  const { events, job, reply, requests } = harness(t, farm, true, 7)
  const tomorrow = plan(farm, 'wait', '1', 1)
  reply([tomorrow])
  reply([plan(tomorrow.state, 'wait', '1', 1)])
  assert.equal(requests.length, 2)
  const end = events.clips.at(-1).step.state
  assert.equal(end.day, 3)
  assert.equal(end.missed, 0)
  assert.match(scheduleStop(farm, end, false), /due today/)
  job.stop()
  assert.deepEqual(events.committed, [])
  assert.deepEqual(farm, initial())
})

for (const [changes, error, expected] of [
  [{ stock: { ...emptyStock(), wheat: 6 } }, false, 'Order ready to deliver'],
  [{ deliveries: 1, contract: null }, false, 'Order delivered'],
  [{ silo: true, stock: { ...emptyStock(), carrot: 100, corn: 50 } }, false, 'Storage full'],
  [{ missed: 1, contract: null }, true, 'Order missed'],
  [{}, true, 'Routine needs attention'],
]) {
  test('schedule preview stops after one morning for ' + expected, (t) => {
    const farm = initial()
    const wait = plan(farm, 'wait', '1', 1)
    const { events, job, reply, requests } = harness(t, farm, true, 7)
    const state = { ...wait.state, ...changes }
    reply([wait, { ...plan(state, 'notice', 'Check', 0), program: 'Test', error }])
    assert.equal(requests.length, 1)
    assert.equal(events.clips.length, 2)
    assert.equal(scheduleStop(farm, state, error), expected)
    job.stop()
    assert.deepEqual(events.committed, [])
  })
}

test('a schedule preview stops as soon as the mill finishes an order, before committing it', (t) => {
  const start = {
    ...initial(),
    balance: 5000,
    contract: null,
    deliveries: 3,
    served: ['bakery', 'stand', 'grocer'],
    stock: { ...emptyStock(), wheat: 12 },
  }
  const farm = ship(accept(build(start, 'flour'), 'baker'), 'wheat', 6)
  const { events, job, reply, requests, tick } = harness(t, farm, true, 7)
  const arrival = plan(farm, 'wait', '1', 1)
  const mill = { ...plan(arrival.state, 'process', '6', 2, 0, 'flour'), program: 'Miller' }
  reply([arrival, mill])
  assert.deepEqual(requests[1].farm, mill.state)
  const finished = plan(mill.state, 'wait', '1', 1)
  reply([finished])
  assert.equal(requests.length, 2)
  assert.equal(events.clips.at(-1).step.state.plants.flour.stock, 6)
  assert.equal(scheduleStop(farm, finished.state, false), 'Order ready to deliver')
  assert.equal(farm.plants.flour.incoming, 6)
  assert.deepEqual(events.committed, [])
  job.pause()
  for (let i = 0; i < 10 && !events.finished; i++) tick()
  assert.deepEqual(
    events.committed.map((step) => step.state),
    [arrival.state, mill.state, finished.state],
  )
  assert.equal(requests.length, 2)
})

test('cancelling while planning the second morning never publishes the first morning', (t) => {
  const farm = initial()
  const { worker, events, job, reply, requests, tick } = harness(t, farm, true, 7)
  const wait = plan(farm, 'wait', '1', 1)
  reply([wait])
  assert.equal(requests.length, 2)
  const receive = worker.onmessage
  job.stop()
  receive({ data: { id: worker.id, steps: [plan(wait.state, 'wait', '1', 1)] } })
  tick()
  assert.equal(worker.terminated, true)
  assert.equal(events.clips, undefined)
  assert.deepEqual(events.committed, [])
})

test('a later planning failure discards every unplayed morning', (t) => {
  const farm = initial()
  const { worker, events, reply, tick } = harness(t, farm, true, 7)
  reply([plan(farm, 'wait', '1', 1)])
  worker.onmessage({ data: { id: worker.id, error: 'Script exceeds 300 commands.' } })
  tick()
  assert.equal(events.error, 'Script exceeds 300 commands.')
  assert.equal(events.clips, undefined)
  assert.equal(events.finished, 0)
  assert.deepEqual(events.committed, [])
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

test('two active units on one field reach the renderer and Stop saves only completed trips', (t) => {
  const farm = buyMachine({ ...initial(), balance: 5000 }, 'a84', 0)
  const program = { name: 'North', role: 'field', fields: [], code: 'print(1)' }
  const ids = machines(farm)
    .filter((m) => m.kind === 'tractor')
    .map((m) => m.id)
  const { events, job, reply, requests, tick } = harness(t, farm, true, 0, {
    program,
    machineId: ids[0],
  })
  assert.equal(requests[0].program, program)
  assert.equal(requests[0].machineId, ids[0])

  let state = farm
  const steps = ids.map((machineId, jobId) => {
    const view = machineView(state, machineId, 0)
    const trip = plan(view, 'drive', '', 1)
    state = commitMachine(state, trip.state, machineId, 0)
    return {
      ...trip,
      program: 'Drive',
      jobId,
      machineId,
      vehicle: { from: view.fields[0], to: trip.state.fields[0] },
      state,
    }
  })
  reply(steps)
  const [first, second] = events.clips
  assert.ok(first.start < second.start && second.start < first.end)
  assert.match(second.waitReason, /entrance/)
  job.pause()
  tick()
  tick()
  assert.deepEqual(
    events.activities.map((a) => a.step.machineId),
    ids,
  )
  assert.ok(events.activities[0].progress > events.activities[1].progress)
  tick()
  tick()
  job.stop()
  assert.equal(events.committed.length, 1)
  assert.equal(events.committed[0].state.fields[0].last, 'entrance')
  assert.equal(events.committed[0].state.extraTractors[0].last, -1)
})

test('a fast morning shows its whole plan in Operations but commits only the final state', (t) => {
  const farm = initial()
  const { events, reply, tick } = harness(t, farm, false, 0, { fast: true })
  const wait = plan(farm, 'wait', '1', 1)
  const drive = plan(wait.state, 'drive', '', 1)
  const park = plan(drive.state, 'park', '', 2)
  reply([wait, drive, park])
  assert.deepEqual(events.clips.map((clip) => clip.step), [wait, drive, park])
  tick()
  tick()
  tick()
  assert.deepEqual(events.committed, [])
  assert.deepEqual(events.activities, [])
  tick()
  assert.deepEqual(events.committed, [park])
  assert.equal(events.finished, 1)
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

test('line playback stops between move and work, steps calculations and pauses after the final action', (t) => {
  const farm = initial()
  const seen = []
  const { worker, job, tick, events } = harness(t, farm, false, 0, {
    breakpoint: (s) => s.line === 3 || s.line === 5,
    inspectLine: (s) => seen.push(s.line),
  })
  const drive = plan(farm, 'drive', '', 1)
  const move = plan(drive.state, 'move', 'right', 2)
  const work = plan(move.state, 'work', '0', 4)
  worker.onmessage({
    data: { id: worker.id, steps: [drive, move, work], tracing: true },
  })
  assert.equal(events.frames.size, 0)
  worker.onmessage({
    data: {
      id: worker.id,
      trace: {
        frames: [
          { line: 3, actions: 2 },
          { line: 4, actions: 2 },
          { line: 5, actions: 3 },
        ],
      },
    },
  })
  for (let i = 0; i < 20; i++) tick()
  assert.deepEqual(events.committed, [drive, move])
  assert.deepEqual(seen, [3])
  job.step()
  tick()
  assert.deepEqual(seen, [3, 4])
  assert.deepEqual(events.committed, [drive, move])
  job.pause()
  for (let i = 0; i < 20; i++) tick()
  assert.deepEqual(events.committed, [drive, move, work])
  assert.deepEqual(seen, [3, 4, 5])
  assert.equal(events.finished, 0)
  job.pause()
  tick()
  assert.equal(events.finished, 1)
})

test('a failed inspector worker cannot discard or double-play a valid plan', (t) => {
  const farm = initial()
  const { worker, tick, events } = harness(t, farm, false)
  const step = plan(farm, 'print', 'Done', 1)
  const reply = worker.onmessage
  reply({ data: { id: worker.id, steps: [step], tracing: true } })
  worker.onerror()
  reply({ data: { id: worker.id, trace: { frames: [] } } })
  tick()
  assert.deepEqual(events.committed, [step])
  assert.equal(events.error, undefined)
  assert.equal(events.finished, 1)
})
