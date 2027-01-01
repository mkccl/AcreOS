import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense, useState } from 'react'

import { FarmLoading } from '@/components/start-menu/farm-loading'
import { TitleScreen } from '@/components/start-menu/title-screen'
import { pageHead, publicPageMeta } from '@/lib/seo'
import type { SavedFarm } from '@/lib/saves'

const Game = lazy(() => import('@/game/Game'))

export const Route = createFileRoute('/')({
  head: () => pageHead(publicPageMeta.home),
  component: Home,
})

function Home() {
  const [playing, setPlaying] = useState<SavedFarm | null>(null)
  const [manage, setManage] = useState<SavedFarm | null>(null)

  if (!playing) return <TitleScreen initialSave={manage} onPlay={setPlaying} />

  return (
    <Suspense fallback={<FarmLoading slot={playing.slot} name={playing.farm.name} />}>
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
