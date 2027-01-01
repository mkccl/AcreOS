import { useEffect, useState } from 'react'

import { PixelButton } from '@/components/ui/pixel-button'
import type { useSoundSettings } from '@/lib/useSoundSettings'

export function Settings({ sound }: { sound: ReturnType<typeof useSoundSettings> }) {
  const [fullscreen, setFullscreen] = useState(Boolean(document.fullscreenElement))
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const update = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }

  return (
    <>
      <PixelButton
        className="menu-toggle"
        aria-pressed={!sound.muted}
        onClick={() => sound.toggle('muted')}
      >
        Game sound <span>{sound.muted ? 'Off' : 'On'}</span>
      </PixelButton>
      <PixelButton
        className="menu-toggle"
        disabled={sound.muted}
        aria-pressed={sound.music}
        onClick={() => sound.toggle('music')}
      >
        In-game music <span>{sound.music ? 'On' : 'Off'}</span>
      </PixelButton>
      {document.fullscreenEnabled && (
        <PixelButton className="menu-toggle" aria-pressed={fullscreen} onClick={toggleFullscreen}>
          Fullscreen <span>{fullscreen ? 'On' : 'Off'}</span>
        </PixelButton>
      )}
      {failed && <p role="alert">This browser blocked fullscreen.</p>}
    </>
  )
}
