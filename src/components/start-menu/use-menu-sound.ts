import { useEffect, useRef } from 'react'

export function useMenuSound() {
  const audio = useRef<AudioContext | null>(null)
  useEffect(
    () => () => {
      void audio.current?.close()
      audio.current = null
    },
    [],
  )

  return function playSound() {
    if (!window.AudioContext) return
    try {
      const context = (audio.current ??= new AudioContext())
      if (context.state === 'suspended') void context.resume().catch(() => {})
      const tone = context.createOscillator()
      const gain = context.createGain()
      const now = context.currentTime
      tone.type = 'triangle'
      tone.frequency.setValueAtTime(740, now)
      tone.frequency.exponentialRampToValueAtTime(380, now + 0.075)
      gain.gain.setValueAtTime(0.09, now)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09)
      tone.connect(gain).connect(context.destination)
      tone.start()
      tone.stop(now + 0.09)
    } catch {
      // Restricted audio must not block menu actions.
    }
  }
}
