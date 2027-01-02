import type { Farm, Step, Tool } from './farm'

export type Cue = Tool | 'achievement'

export const fadeOutSeconds = 0.25

export function workCue(before: Farm, step: Step): Tool | undefined {
  if (step.kind !== 'work' || step.error) return
  const from = before.fields[step.field]
  const to = step.state.fields[step.field]
  // Progress grows by one section or clears on completion. Retracing a
  // finished section or cultivating an already tilled row changes neither.
  const changed = step.worked?.some(
    (i) => from.rows[i].progress?.sections.length !== to.rows[i].progress?.sections.length,
  )
  const tool = step.vehicle?.from.tool ?? from.tool
  if (changed && tool !== 'none') return tool
}

function createMusic(ctx: AudioContext) {
  const hz = 16000,
    tau = 2 * Math.PI
  const sine = Float32Array.from({ length: 8192 }, (_, i) => Math.sin((tau * i) / 8192))
  const wave = (cycles: number) => sine[(cycles * 8192) & 8191]!

  // Eight bars of soft plucked strings, with tails across the loop.
  const music = ctx.createBuffer(1, 24 * hz, hz)
  const strings = music.getChannelData(0)
  function pluck(at: number, note: number, volume: number) {
    const f = 440 * 2 ** ((note - 69) / 12)
    let decay = volume,
      overtone = 0.26
    for (let i = 0; i < 3 * hz; i++) {
      const t = i / hz,
        p = t * f,
        j = (at * hz + i) % strings.length
      strings[j] =
        strings[j]! +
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

  return music
}

// Sources and licenses are listed in public/audio/CREDITS.md.
const recordings = {
  cultivator: 'soil.wav',
  seeder: 'seeds.wav',
  sprayer: 'water.wav',
  harvester: 'harvest.wav',
  achievement: 'chime.wav',
  meadow: 'meadow.mp3',
}

export function createFarmAudio(ctx: AudioContext) {
  let disposed = false
  let enabled = false
  const effects = new Set<() => void>()
  function voice(buffer: AudioBuffer, loop: boolean) {
    const src = ctx.createBufferSource()
    const gain = ctx.createGain()
    src.buffer = buffer
    src.loop = loop
    gain.gain.value = loop ? 0 : 1
    src.connect(gain).connect(ctx.destination)
    function fade() {
      gain.gain.setTargetAtTime(0, ctx.currentTime, 0.025)
      src.stop(ctx.currentTime + fadeOutSeconds)
    }
    src.onended = () => {
      effects.delete(fade)
      src.disconnect()
      gain.disconnect()
    }
    if (!loop) effects.add(fade)
    return { src, level: gain.gain, fade }
  }

  const backing = voice(createMusic(ctx), true)
  backing.src.start()
  let meadow: ReturnType<typeof voice> | undefined
  const cues = new Map<Cue, AudioBuffer>()
  const controller = new AbortController()

  // Decode each recording independently so a slow or missing file only
  // affects that sound. A cue that misses its action must never play late.
  async function load(name: keyof typeof recordings) {
    try {
      const response = await fetch('/audio/' + recordings[name], { signal: controller.signal })
      if (!response.ok) return
      const buffer = await ctx.decodeAudioData(await response.arrayBuffer())
      if (disposed) return
      if (name === 'meadow') {
        meadow = voice(buffer, true)
        meadow.src.start()
        updateMeadow()
      } else {
        cues.set(name, buffer)
      }
    } catch {
      // Aborted requests and unsupported formats leave the game playable.
    }
  }

  function updateMeadow() {
    meadow?.level.setTargetAtTime(enabled ? 0.045 : 0, ctx.currentTime, 0.25)
  }

  const ready = Promise.all((Object.keys(recordings) as (keyof typeof recordings)[]).map(load))
  let nextWork = 0
  let nextAchievement = 0
  return {
    ready,
    update(active: boolean, withMusic: boolean): void {
      if (disposed) return
      enabled = active
      const now = ctx.currentTime
      updateMeadow()
      backing.level.setTargetAtTime(active && withMusic ? 0.052 : 0, now, 0.12)
      if (!active) for (const fade of effects) fade()
    },
    play(cue: Cue): void {
      if (!enabled || disposed || ctx.state !== 'running') return
      const buffer = cues.get(cue)
      if (!buffer) return
      // A fast frame can commit many sections at once. Never queue a backlog.
      const now = ctx.currentTime
      if (cue === 'achievement') {
        if (now < nextAchievement) return
        nextAchievement = now + buffer.duration
        nextWork = nextAchievement
      } else {
        if (now < nextWork) return
        nextWork = now + 1.1 + Math.random() * 0.5
      }
      const { src, level } = voice(buffer, false)
      level.value = cue === 'achievement' ? 0.115 : 0.16
      if (cue !== 'achievement') src.playbackRate.value = 0.93 + 0.14 * Math.random()
      src.start()
    },
    dispose(): void {
      if (disposed) return
      disposed = true
      controller.abort()
      backing.fade()
      meadow?.fade()
      for (const fade of effects) fade()
    },
  }
}
