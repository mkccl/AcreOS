import { useEffect, useRef } from 'react'
import { createFarmAudio, fadeOutSeconds, type Cue } from './farmAudio'
import { useSoundSettings } from '../lib/useSoundSettings'

export function useFarmAudio(active: boolean) {
  const sound = useSoundSettings()
  const { muted, music } = sound
  const player = useRef<{ ctx: AudioContext; bank: ReturnType<typeof createFarmAudio> } | null>(
    null,
  )

  useEffect(() => {
    if (muted || !window.AudioContext) return
    let ctx: AudioContext | undefined
    try {
      if (!player.current) {
        ctx = new AudioContext()
        player.current = { ctx, bank: createFarmAudio(ctx) }
      }
    } catch {
      // Restricted audio must never block playing a farm.
      if (ctx) void ctx.close().catch(() => {})
      return
    }
    const audio = player.current.ctx
    function unlock() {
      if (audio.state === 'suspended') void audio.resume().catch(() => {})
    }
    unlock()
    document.addEventListener('click', unlock)
    document.addEventListener('keydown', unlock)
    return () => {
      document.removeEventListener('click', unlock)
      document.removeEventListener('keydown', unlock)
    }
  }, [muted])

  useEffect(() => {
    function sync() {
      player.current?.bank.update(active && !document.hidden && !muted, music)
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [active, muted, music])

  useEffect(() => {
    return () => {
      const current = player.current
      player.current = null
      if (current) {
        current.bank.dispose()
        window.setTimeout(() => void current.ctx.close().catch(() => {}), fadeOutSeconds * 1000)
      }
    }
  }, [])

  function play(cue: Cue) {
    try {
      player.current?.bank.play(cue)
    } catch {
      // A failed sound must never interrupt a committed action.
    }
  }

  return { ...sound, play }
}
