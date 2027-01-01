import { useState } from 'react'

function preference(key: string) {
  try {
    return localStorage.getItem(key) === 'true'
  } catch {
    return false
  }
}

export function useSoundSettings() {
  const [muted, setMuted] = useState(() => preference('acreos:muted'))
  const [music, setMusic] = useState(() => preference('acreos:music'))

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
