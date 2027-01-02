import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense, useState } from 'react'

import { FarmLoading } from '@/components/start-menu/farm-loading'
import { TitleScreen } from '@/components/start-menu/title-screen'
import { pageHead, publicPageMeta } from '@/lib/seo'
import type { FarmStore } from '@/lib/farmStore'
import type { SavedFarm, Slot } from '@/lib/saves'

const Game = lazy(() => import('@/game/Game'))

export const Route = createFileRoute('/')({
  head: () => pageHead(publicPageMeta.home),
  component: Home,
})

function Home() {
  const [playing, setPlaying] = useState<
    (SavedFarm & { store: FarmStore; tutorial?: boolean }) | null
  >(null)
  const [session, setSession] = useState(0)
  const [manage, setManage] = useState<{ slot: Slot; session?: string } | null>(null)

  if (!playing)
    return (
      <TitleScreen
        initialSave={manage}
        onPlay={(save, tutorial) => setPlaying({ ...save, tutorial })}
      />
    )

  return (
    <Suspense fallback={<FarmLoading slot={playing.slot} name={playing.farm.name} />}>
      <Game
        key={`${playing.slot}:${session}`}
        slot={playing.slot}
        save={playing.farm}
        tutorial={playing.tutorial}
        store={playing.store}
        onSwitchSave={(next) => {
          setPlaying({ ...next, store: playing.store })
          setSession((n) => n + 1)
        }}
        onExit={(destination) => {
          setManage(
            destination === 'manage'
              ? { slot: playing.slot, session: playing.store.player?.session }
              : null,
          )
          setPlaying(null)
        }}
      />
    </Suspense>
  )
}
