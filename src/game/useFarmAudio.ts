import { useEffect, useRef, useState } from 'react'
import { createFarmAudio, fadeOutSeconds } from './farmAudio'
import type { Tool } from './farm'

function preference(key: string) {
  try {
    return localStorage.getItem(key) === 'true'
  } catch {
    return false
  }
}

export function useFarmAudio(mode: Tool | 'idle' | 'drive' | 'off') {
  const [muted, setMuted] = useState(() => preference('acreos:muted'))
  const [music, setMusic] = useState(() => preference('acreos:music'))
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
      player.current?.bank.update(document.hidden || muted ? 'off' : mode, music)
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [mode, muted, music])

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

  function toggle(key: 'muted' | 'music') {
    const next = key === 'muted' ? !muted : !music
    if (key === 'muted') setMuted(next)
    else setMusic(next)
    try {
      localStorage.setItem('acreos:' + key, String(next))
    } catch {
      // Keep playing with the in-memory preference.
    }
  }
  return { muted, music, toggle }
}
