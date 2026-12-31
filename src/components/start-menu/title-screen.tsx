import { useEffect, useRef, useState, type ReactNode } from 'react'

import { ButtonSound, PixelButton } from '@/components/ui/pixel-button'

export function TitleScreen({ children }: { children: ReactNode }) {
  const audio = useRef<AudioContext | null>(null)
  const [muted, setMuted] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [canExpand, setCanExpand] = useState(false)

  useEffect(() => {
    setCanExpand(document.fullscreenEnabled)
    const update = () => setFullscreen(Boolean(document.fullscreenElement))
    update()
    document.addEventListener('fullscreenchange', update)
    try {
      setMuted(localStorage.getItem('acreos:muted') === 'true')
    } catch {
      // The sound switch still works without browser storage.
    }
    return () => {
      document.removeEventListener('fullscreenchange', update)
      void audio.current?.close()
      audio.current = null
    }
  }, [])

  function playSound() {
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

  function toggleMute() {
    if (muted) playSound()
    setMuted(!muted)
    try {
      localStorage.setItem('acreos:muted', String(!muted))
    } catch {
      // Keep the preference for this session.
    }
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      setCanExpand(false)
    }
  }

  return (
    <main className="title-screen">
      <div className="display-controls">
        <PixelButton
          onClick={toggleMute}
          aria-label={muted ? 'Unmute sound' : 'Mute sound'}
          title={muted ? 'Unmute sound' : 'Mute sound'}
        >
          <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d="M1 6H4V5H5V4H6V3H7V2H8V14H7V13H6V12H5V11H4V10H1Z" />
            {muted ? (
              <path d="M10 6H11V7H12V8H13V7H14V6H15V8H14V9H15V11H14V10H13V9H12V10H11V11H10V9H11V8H10Z" />
            ) : (
              <path d="M10 5H11V6H12V10H11V11H10V9H11V7H10ZM12 3H13V4H14V5H15V11H14V12H13V13H12V11H13V10H14V6H13V5H12Z" />
            )}
          </svg>
        </PixelButton>
        {canExpand && (
          <PixelButton
            onClick={toggleFullscreen}
            aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          >
            <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path
                d={
                  fullscreen
                    ? 'M1 5H5V1H7V7H1ZM9 1H11V5H15V7H9ZM1 9H7V15H5V11H1ZM9 9H15V11H11V15H9Z'
                    : 'M1 1H7V3H3V7H1ZM9 1H15V7H13V3H9ZM1 9H3V13H7V15H1ZM13 9H15V15H9V13H13Z'
                }
              />
            </svg>
          </PixelButton>
        )}
      </div>
      <ButtonSound.Provider value={muted ? null : playSound}>{children}</ButtonSound.Provider>
    </main>
  )
}
