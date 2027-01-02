import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { dispatchHarvester, initial, plan, SECTIONS, tools } from '../src/game/farm.ts'
import { createFarmAudio, workCue } from '../src/game/farmAudio.ts'

test('only work that actually changes a section makes a field sound', () => {
  let farm = initial()
  function apply(kind, value, expected) {
    const step = plan(farm, kind, value, 1)
    assert.equal(workCue(farm, step), expected)
    farm = step.state
  }
  apply('drive', '')
  apply('move', 'right')
  apply('work', '0', 'cultivator')
  apply('move', 'left')
  apply('work', '0')
  for (let i = 0; i < SECTIONS; i++) {
    apply('move', 'right')
    apply('work', '0', i === 0 ? undefined : 'cultivator')
  }
  assert.equal(farm.fields[0].rows[0].state, 'tilled')
  apply('move', 'left')
  apply('work', '0')
  apply('park', '')
  apply('attach', 'seeder')
  apply('drive', '')
  apply('move', 'right')
  apply('work', '0', 'seeder')
})

test('a dispatched harvest sounds like crops even when the tractor has another tool', () => {
  let farm = initial()
  Object.assign(farm.fields[0].rows[0], { state: 'ripe', crop: 'wheat' })
  const steps = dispatchHarvester(farm, 0, 'grain')
  assert.equal(steps.filter((s) => s.kind === 'work').length, SECTIONS)
  for (const step of steps) {
    assert.equal(workCue(farm, step), step.kind === 'work' ? 'harvester' : undefined)
    farm = step.state
  }
})

// Capture samples as soon as the source takes its buffer, as some audio engines do.
function audioContext(t, unavailable) {
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === unavailable) return new Response(null, { status: 404 })
    return new Response(await readFile(new URL('../public' + url, import.meta.url)))
  })
  const sources = []
  return {
    sources,
    currentTime: 0,
    state: 'running',
    createBuffer(channels, length, rate) {
      const samples = new Float32Array(length)
      return { duration: length / rate, getChannelData: () => samples }
    },
    async decodeAudioData(bytes) {
      // Only emulate decoding. Check that the real files are present and nonempty.
      if (bytes.byteLength < 1000) throw Error('Empty recording')
      const data = new Uint8Array(bytes)
      const wave = Buffer.from(bytes, 0, 4).toString() === 'RIFF'
      return { duration: wave ? bytes.byteLength / 48000 : 52, getChannelData: () => data }
    },
    createGain() {
      return {
        gain: {
          setTargetAtTime(value) {
            this.value = value
          },
        },
        connect() {},
        disconnect() {},
      }
    },
    createBufferSource() {
      return {
        playbackRate: { value: 1 },
        set buffer(buffer) {
          this.duration = buffer.duration
          this.samples = buffer.getChannelData(0).slice()
        },
        connect(node) {
          this.level = node.gain
          return node
        },
        start() {
          sources.push(this)
        },
        stop(time) {
          this.stopTime = time
        },
        disconnect() {},
      }
    },
  }
}

test('only meadow and optional music loop, with short, spaced-out action cues', async (t) => {
  const ctx = audioContext(t)
  const bank = createFarmAudio(ctx)
  bank.update(true, false)
  bank.play('seeder')
  await bank.ready
  const { sources } = ctx
  assert.equal(sources.length, 2)
  assert.ok(sources.every((src) => src.loop))
  assert.equal(sources.filter((src) => src.level.value > 0).length, 1)
  bank.update(true, true)
  assert.ok(sources.every((src) => src.level.value > 0))

  for (const tool of tools) {
    ctx.currentTime += 2
    for (let i = 0; i < 50; i++) bank.play(tool)
  }
  assert.equal(sources.length, 2 + tools.length)
  bank.play('achievement')
  bank.play('achievement')
  assert.equal(sources.length, 2 + tools.length + 1)
  assert.ok(sources.slice(2).every((src) => !src.loop && src.duration < 1.5))
  assert.ok(sources.every((src) => src.samples.some((v) => v !== 0)))
})

test('disabled, suspended and disposed audio drops cues and fades active sounds', async (t) => {
  const ctx = audioContext(t)
  const bank = createFarmAudio(ctx)
  await bank.ready
  bank.update(true, false)
  bank.play('achievement')
  const { sources } = ctx
  assert.equal(sources.length, 3)
  bank.update(false, true)
  assert.ok(sources.every((src) => src.level.value === 0))
  assert.ok(sources.at(-1).stopTime > 0)
  sources.at(-1).onended()
  ctx.currentTime = 3
  bank.play('seeder')
  bank.update(true, false)
  ctx.state = 'suspended'
  bank.play('achievement')
  assert.equal(sources.length, 3)
  ctx.state = 'running'
  bank.play('seeder')
  assert.equal(sources.length, 4)
  bank.dispose()
  assert.ok(sources.every((src) => src.stopTime > 0))
  ctx.currentTime = 6
  bank.update(true, true)
  bank.play('achievement')
  assert.equal(sources.length, 4)
})

test('a missing cue does not block the rest of the recordings', async (t) => {
  const ctx = audioContext(t, '/audio/soil.wav')
  const bank = createFarmAudio(ctx)
  bank.update(true, false)
  await bank.ready
  bank.play('cultivator')
  assert.equal(ctx.sources.length, 2)
  bank.play('harvester')
  assert.equal(ctx.sources.length, 3)
})

test('a late decode never starts ambience after leaving the farm', async (t) => {
  const ctx = audioContext(t)
  const bank = createFarmAudio(ctx)
  bank.update(true, true)
  bank.dispose()
  await bank.ready
  assert.ok(ctx.sources.every((src) => src.stopTime > 0))
})
