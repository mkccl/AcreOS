import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense, useState } from 'react'

import { PixelButton } from '@/components/ui/pixel-button'
import { TitleScreen } from '@/components/start-menu/title-screen'
import { FarmDialog, type FarmAction } from '@/components/start-menu/farm-dialog'
import { SavePicker } from '@/components/start-menu/save-picker'
import { slotLabel, slots, writeFarm, type Farm, type Slot } from '@/lib/saves'

const Game = lazy(() => import('@/game/Game'))

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  const [selected, setSelected] = useState<Slot>(slots[0])
  const [active, setActive] = useState<Farm | null>(null)
  const [playing, setPlaying] = useState(false)
  const [action, setAction] = useState<FarmAction | null>(null)
  const [error, setError] = useState<string | null>(null)

  function save(slot: Slot, previous: Farm | null, next: Farm | null) {
    try {
      writeFarm(slot, previous, next)
      setSelected(slot)
      setActive(next)
      setPlaying(next !== null && action?.kind !== 'rename')
      changeDialog(null)
    } catch {
      setError('Couldn’t update this save. Check browser storage and reload to try again.')
    }
  }

  function changeDialog(next: FarmAction | null) {
    setError(null)
    setAction(next)
  }

  function confirm(name: string) {
    if (!action) return
    const { slot, farm, kind } = action
    const now = Date.now()
    if (kind === 'create') save(slot, null, { name, createdAt: now, lastPlayedAt: now })
    else save(slot, farm, kind === 'delete' ? null : { ...farm, name })
  }

  if (playing && active) {
    return (
      <Suspense
        fallback={
          <TitleScreen>
            <p>Loading farm…</p>
          </TitleScreen>
        }
      >
        <Game
          slot={selected}
          save={active}
          onExit={(latest) => {
            setPlaying(false)
            setActive(latest)
          }}
        />
      </Suspense>
    )
  }

  return (
    <TitleScreen>
      {active ? (
        <section className="game-panel farm-overview">
          <img className="slot-art" src={`/menu/${selected}.svg`} alt="" />
          <span className="pixel-label">{slotLabel(selected)}</span>
          <h1>{active.name}</h1>
          <p>Created {new Date(active.createdAt).toLocaleDateString()}</p>
          <PixelButton
            tone="primary"
            onClick={() => save(selected, active, { ...active, lastPlayedAt: Date.now() })}
          >
            Resume game
          </PixelButton>
          <div className="panel-actions">
            <PixelButton
              onClick={() => changeDialog({ kind: 'rename', farm: active, slot: selected })}
            >
              Rename
            </PixelButton>
            <PixelButton
              onClick={() => changeDialog({ kind: 'delete', farm: active, slot: selected })}
            >
              Delete save
            </PixelButton>
          </div>
          <PixelButton
            onClick={() => {
              setError(null)
              setActive(null)
            }}
          >
            Back to menu
          </PixelButton>
        </section>
      ) : (
        <>
          <SavePicker
            dialogOpen={action !== null}
            selected={selected}
            setSelected={setSelected}
            onSelect={(slot, farm) => {
              setError(null)
              if (farm) save(slot, farm, { ...farm, lastPlayedAt: Date.now() })
              else changeDialog({ kind: 'create', slot, farm })
            }}
          />
          <div className="menu-hints" aria-hidden="true">
            <span>
              <kbd>↑</kbd>
              <kbd>↓</kbd> Navigate
            </span>
            <span>
              <kbd>Enter</kbd> Select
            </span>
          </div>
        </>
      )}
      <div className="storage-note">
        <svg width="18" height="18" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
          <path
            fillRule="evenodd"
            d="M1 1H12V2H13V3H14V4H15V15H1ZM4 2V7H11V2ZM8 3H10V6H8ZM4 10V14H12V10Z"
          />
        </svg>
        Local saves
      </div>
      {action && (
        <FarmDialog
          action={action}
          onCancel={() => changeDialog(null)}
          onConfirm={confirm}
          error={error}
        />
      )}
      {!action && error && <p role="alert">{error}</p>}
    </TitleScreen>
  )
}
