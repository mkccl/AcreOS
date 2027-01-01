import type { Tool } from './farm'

type Mode = 'idle' | 'drive' | Tool | 'off'

export const fadeOutSeconds = 0.25

export function createFarmAudio(ctx: AudioContext) {
  const hz = 16000,
    tau = 2 * Math.PI
  const sine = Float32Array.from({ length: 8192 }, (_, i) => Math.sin((tau * i) / 8192))
  const wave = (cycles: number) => sine[(cycles * 8192) & 8191]!
  const noise = () => 2 * Math.random() - 1
  let disposed = false

  function loop(seconds: number, sample?: (t: number) => number) {
    const src = ctx.createBufferSource(),
      gain = ctx.createGain()
    const buffer = ctx.createBuffer(1, seconds * hz, hz)
    const data = buffer.getChannelData(0)
    if (sample) {
      for (let i = 0; i < data.length; i++) data[i] = sample(i / hz)
    }
    src.buffer = buffer
    src.loop = true
    gain.gain.value = 0
    src.connect(gain).connect(ctx.destination)
    src.onended = () => {
      src.disconnect()
      gain.disconnect()
    }
    return { src, data, level: gain.gain }
  }

  // Four uneven exhaust pulses, body resonance and injector knock.
  let rumble = 0,
    knock = 0
  const engine = loop(6, (t) => {
    const p = 28 * t + 0.09 * wave((5 * t) / 6) + 0.018 * wave((19 * t) / 6)
    const x = p % 1
    rumble += 0.09 * (noise() - rumble)
    knock += 0.36 * (noise() - knock)
    const hit = Math.exp(-6 * x) * (0.8 + 0.17 * wave(Math.floor(p) / 4))
    return (
      0.18 * wave(p) +
      0.25 * wave(2 * p) +
      0.12 * wave(3 * p) +
      hit * (0.54 * wave(4 * x) + 0.23 * wave(11 * x) + 0.18 * noise() + 0.95 * knock) +
      0.58 * rumble
    )
  })

  let grit = 0,
    stone = 0
  const cultivator = loop(5, () => {
    grit += 0.19 * (noise() - grit)
    stone = Math.random() < 0.006 ? Math.random() : 0.973 * stone
    return grit * (0.62 + stone) + 0.24 * stone * noise()
  })
  let seed = 0
  const seeder = loop(5, (t) => {
    if (Math.random() < 0.005) seed = 0.4 + 0.35 * wave(9 * t)
    seed *= 0.986
    return seed * (noise() + 0.36 * wave(1732 * t))
  })
  let straw = 0
  const harvester = loop(6, (t) => {
    straw += 0.31 * (noise() - straw)
    return (
      (0.43 + 0.26 * wave(5 * t)) * (straw + 0.25 * wave(137 * t)) +
      0.16 * wave(82 * t + 0.1 * wave(5 * t))
    )
  })

  let air = 0,
    low = 0
  const wind = loop(17, (t) => {
    air += 0.105 * (noise() - air)
    low += 0.027 * (air - low)
    return (air - low) * (0.61 + 0.22 * wave((3 * t) / 17) + 0.16 * wave((7 * t) / 17))
  })
  const birds = loop(37)
  for (const start of [3, 3.27, 4.1, 16, 16.23, 28, 29.4, 29.63]) {
    const f = 2250 + 420 * noise()
    for (let i = 0; i < 3200; i++) {
      const t = i / hz
      birds.data[Math.round(start * hz) + i] =
        wave(2.5 * t) ** 2 * wave(f * t + 1550 * t * t + 1.4 * wave(12 * t))
    }
  }

  // Eight bars of soft plucked strings, with tails across the loop.
  const music = loop(24)
  function pluck(at: number, note: number, volume: number) {
    const f = 440 * 2 ** ((note - 69) / 12)
    const a = music.data
    let decay = volume,
      overtone = 0.26
    for (let i = 0; i < 3 * hz; i++) {
      const t = i / hz,
        p = t * f,
        j = (at * hz + i) % a.length
      a[j] =
        a[j]! +
        decay * Math.min(1, t * 75) * (wave(p) + 0.32 * wave(p * 1.003) + overtone * wave(2 * p))
      decay *= 0.99987
      overtone *= 0.99975
    }
  }
  const roots = [50, 47, 43, 45, 50, 42, 43, 45]
  roots.forEach((root, bar) => {
    const at = bar * 3
    pluck(at, root, 0.52)
    pluck(at + 0.75, root + 7, 0.31)
    pluck(at + 1.875, root + 12, 0.23)
    pluck(at + 0.375, [66, 62, 71, 69, 64, 69, 67, 64][bar]!, 0.35)
    if (bar % 2 === 0) pluck(at + 1.5, [69, 74, 66, 71][bar / 2]!, 0.28)
  })

  const voices = [engine, cultivator, seeder, harvester, wind, birds, music]
  for (const { src } of voices) src.start()
  return {
    update(mode: Mode, music: boolean): void {
      if (disposed) return
      const now = ctx.currentTime,
        idle = mode === 'idle',
        drive = mode === 'drive'
      if (mode !== 'off')
        engine.src.playbackRate.setTargetAtTime(idle ? 1 : drive ? 1.78 : 2.08, now, 0.32)
      const levels = [
        idle ? 0.095 : drive ? 0.13 : 0.16,
        mode === 'cultivator' ? 0.13 : 0,
        mode === 'seeder' ? 0.115 : 0,
        mode === 'harvester' ? 0.12 : 0,
        mode === 'sprayer' ? 0.18 : 0.085,
        0.014,
        music ? 0.052 : 0,
      ]
      voices.forEach(({ level }, i) =>
        level.setTargetAtTime(mode === 'off' ? 0 : levels[i]!, now, 0.12),
      )
    },
    dispose(): void {
      if (disposed) return
      disposed = true
      const now = ctx.currentTime
      for (const { src, level } of voices) {
        level.setTargetAtTime(0, now, 0.025)
        src.stop(now + fadeOutSeconds)
      }
    },
  }
}
