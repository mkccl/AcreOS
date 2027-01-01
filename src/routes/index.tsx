import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense, useState } from 'react'

import { TitleScreen } from '@/components/start-menu/title-screen'
import type { SavedFarm } from '@/lib/saves'

const Game = lazy(() => import('@/game/Game'))

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  const [playing, setPlaying] = useState<SavedFarm | null>(null)
  const [manage, setManage] = useState<SavedFarm | null>(null)

  if (!playing) return <TitleScreen initialSave={manage} onPlay={setPlaying} />

  return (
    <Suspense fallback={<main className="title-screen">Loading farm…</main>}>
      <Game
        slot={playing.slot}
        save={playing.farm}
        onExit={(farm) => {
          setManage(farm && { slot: playing.slot, farm })
          setPlaying(null)
        }}
      />
    </Suspense>
  )
}
