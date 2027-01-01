import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { ButtonSound, PixelButton } from '@/components/ui/pixel-button'
import { offers } from '@/game/market'
import {
  activeRules,
  formatRuleList,
  recordedSeasons,
  seasonMastery,
  seasonNumber,
  seasonStars,
} from '@/game/seasons'
import { stageReviewedDemoScript } from '@/game/scriptShare'
import { TitleSharedScriptDialog, useSharedScriptHash } from '@/game/SharedScriptDialog'
import type { TutorialLevel } from '@/game/tutorial/levels'
import { backupFilename, createBackup, restoreBackup } from '@/lib/backups'
import {
  readMenuSaves,
  slotLabel,
  writeFarm,
  type SavedFarm,
  type Slot,
  type Farm,
} from '@/lib/saves'
import { useCopy } from '@/lib/useCopy'
import { useSoundSettings } from '@/lib/useSoundSettings'
import { FarmDialog, type FarmAction } from './farm-dialog'
import { downloadBackup, RestoreDialog } from './import-backup'
import { MenuList } from './menu-list'
import { SavePicker } from './save-picker'
import { Settings } from './settings'
import { useMenuSound } from './use-menu-sound'

const sections = {
  new: 'New Game',
  load: 'Load Game',
  guide: 'How to Play',
  settings: 'Settings',
}

type TitleScreenProps = {
  initialSave: SavedFarm | null
  onPlay: (save: SavedFarm, level?: TutorialLevel) => void
}

export function TitleScreen({ initialSave, onPlay }: TitleScreenProps) {
  const navigate = useNavigate()
  const [section, setSection] = useState<keyof typeof sections | null>(null)
  const [saves, setSaves] = useState<ReturnType<typeof readMenuSaves>>()
  const [selected, setSelected] = useState(initialSave)
  const [action, setAction] = useState<FarmAction | null>(null)
  const [backup, setBackup] = useState<Farm | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const shared = useSharedScriptHash()
  const sound = useSoundSettings()
  const playSound = useMenuSound()

  useEffect(() => {
    const refresh = () => setSaves(readMenuSaves())
    refresh()
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [])

  function clearMessages() {
    setError(null)
    setNotice(null)
  }

  function openSection(next: keyof typeof sections) {
    clearMessages()
    setSection(next)
  }

  function changeDialog(next: FarmAction | null) {
    clearMessages()
    setAction(next)
  }

  function back() {
    clearMessages()
    if (selected) setSelected(null)
    else setSection(null)
  }

  function save(slot: Slot, previous: Farm | null, next: Farm | null, level?: TutorialLevel) {
    try {
      writeFarm(slot, previous, next)
    } catch {
      setError('Couldn’t update this save. Check browser storage and reload to try again.')
      return
    }
    changeDialog(null)
    if (next && action?.kind !== 'rename') {
      onPlay({ slot, farm: next }, level)
    } else {
      setSaves(readMenuSaves())
      setSelected(next && { slot, farm: next })
      if (!next) setSection(null)
    }
  }

  function resume({ slot, farm }: SavedFarm) {
    save(slot, farm, { ...farm, lastPlayedAt: Date.now() })
  }

  function exportFarm({ slot, farm }: SavedFarm) {
    clearMessages()
    try {
      const filename = backupFilename(farm)
      downloadBackup(createBackup(slot, farm), filename)
      setNotice(`Download started: ${filename}`)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  function restore(slot: Slot, keepSchedules: boolean) {
    if (!backup) return
    clearMessages()
    try {
      const farm = restoreBackup(slot, backup, keepSchedules)
      const scheduled = farm.progress?.programs?.some((p) => p.fields.length)
      setBackup(null)
      // Stop at the farm panel. Only the player opens the farm.
      setSelected({ slot, farm })
      setNotice(
        scheduled
          ? 'Farm restored with schedules on. Scheduled scripts run when the next day starts.'
          : 'Farm restored. No scripts are scheduled.',
      )
    } catch (e) {
      setError((e as Error).message)
    }
    setSaves(readMenuSaves())
  }

  function confirm(name: string, seed: string, events?: number, level?: TutorialLevel) {
    if (!action) return
    const { slot, farm, kind } = action
    const now = Date.now()
    if (kind === 'create') {
      const farm = { name, createdAt: now, lastPlayedAt: now, seed, events }
      save(slot, null, farm, level)
    } else save(slot, farm, kind === 'delete' ? null : { ...farm, name })
  }

  const latest = saves?.latest
  const validSaves: SavedFarm[] =
    saves?.entries.flatMap(({ slot, farm }) =>
      farm && farm !== 'unavailable' ? [{ slot, farm }] : [],
    ) ?? []
  const seed = (selected?.farm.progress?.farm ?? selected?.farm)?.seed
  const selectedGame = selected?.farm.progress?.farm
  const selectedSeason = selectedGame ? seasonNumber(selectedGame) : 1
  const selectedRules = selectedGame ? activeRules(selectedGame) : []
  const selectedHistory = selectedGame ? recordedSeasons(selectedGame, offers.length) : []
  const selectedMastery = seasonMastery(selectedHistory)
  const latestSeason = latest?.farm.progress?.farm ? seasonNumber(latest.farm.progress.farm) : 1
  const canCreate = saves?.entries.some(({ farm }) => farm === null)
  const unavailable = saves?.entries.some(({ farm }) => farm === 'unavailable')
  const home = !section && !selected
  const sharedOpen = shared.incoming !== null && saves !== undefined

  return (
    <main className="title-screen">
      <div className="fireflies" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
      </div>
      <ButtonSound.Provider value={sound.muted ? null : playSound}>
        {home ? (
          <section className="main-menu" aria-label="Main menu" inert={!saves}>
            <h1>
              <img className="wordmark" src="/menu/acreos.svg" alt="AcreOS" />
            </h1>
            <MenuList className="menu-choices" dialogOpen={sharedOpen}>
              {latest && (
                <PixelButton className="menu-choice" onClick={() => resume(latest)}>
                  Continue
                  <small>
                    <span>{latest.farm.name}</span>
                    {latestSeason > 1 && ` · Season ${latestSeason}`} · Day{' '}
                    {latest.farm.progress?.farm.day ?? 1}
                  </small>
                </PixelButton>
              )}
              <PixelButton
                className="menu-choice"
                disabled={!canCreate}
                onClick={() => openSection('new')}
              >
                New Game
                {saves && !canCreate && !unavailable && (
                  <small>All slots full</small>
                )}
              </PixelButton>
              <PixelButton className="menu-choice" onClick={() => openSection('load')}>
                Load Game
              </PixelButton>
              <Link
                className="menu-choice"
                to="/challenges"
                onClick={sound.muted ? undefined : playSound}
              >
                Challenges
              </Link>
              <PixelButton className="menu-choice" onClick={() => openSection('guide')}>
                How to Play
              </PixelButton>
              <Link
                className="menu-choice"
                to="/models"
                onClick={sound.muted ? undefined : playSound}
              >
                Model Gallery
              </Link>
              <PixelButton className="menu-choice" onClick={() => openSection('settings')}>
                Settings
              </PixelButton>
            </MenuList>
            {unavailable && (
              <p role="alert">Couldn’t read one or more saves. Check browser storage.</p>
            )}
          </section>
        ) : (
          <MenuList
            key={selected ? 'farm' : section}
            className="game-panel menu-panel"
            onBack={back}
            dialogOpen={action !== null || backup !== null || sharedOpen}
          >
            {selected ? (
              <>
                <span className="pixel-label">
                  {slotLabel(selected.slot)}
                  {selectedSeason > 1 && ` · Season ${selectedSeason}`} · Day{' '}
                  {selected.farm.progress?.farm.day ?? 1}
                </span>
                <h1>{selected.farm.name}</h1>
                <p>Created {new Date(selected.farm.createdAt).toLocaleDateString()}</p>
                {selectedRules.length > 0 && (
                  <p>
                    Season {selectedSeason} rules:{' '}
                    <strong>{formatRuleList(selectedRules)}</strong>
                  </p>
                )}
                {selectedHistory.length > 0 && (
                  <p>
                    {selectedHistory.length}{' '}
                    {selectedHistory.length === 1 ? 'season' : 'seasons'} completed
                    {selectedMastery.mastered
                      ? ` · ${seasonStars(selectedMastery.bestRuleCount)} Master Season`
                      : selectedMastery.bestRuleCount > 0
                        ? ` · Best ${seasonStars(selectedMastery.bestRuleCount)}`
                        : ''}
                  </p>
                )}
                {seed && (
                  <p>
                    Seed <strong>{seed}</strong>
                  </p>
                )}
                {notice && <p>{notice}</p>}
                <PixelButton tone="primary" onClick={() => resume(selected)}>
                  Resume game
                </PixelButton>
                <PixelButton onClick={() => changeDialog({ kind: 'rename', ...selected })}>
                  Rename
                </PixelButton>
                {seed && <CopySeed seed={seed} />}
                <PixelButton onClick={() => exportFarm(selected)}>Download backup</PixelButton>
                <PixelButton onClick={() => changeDialog({ kind: 'delete', ...selected })}>
                  Delete save
                </PixelButton>
              </>
            ) : (
              section && (
                <>
                  <h1>{sections[section]}</h1>
                  {(section === 'new' || section === 'load') && saves && (
                    <SavePicker
                      creating={section === 'new'}
                      entries={saves.entries}
                      onSelect={(slot, farm) => {
                        clearMessages()
                        if (farm) setSelected({ slot, farm })
                        else changeDialog({ kind: 'create', slot, farm })
                      }}
                      onImport={(farm) => {
                        clearMessages()
                        setBackup(farm)
                      }}
                    />
                  )}
                  {section === 'settings' && <Settings sound={sound} />}
                  {section === 'guide' && (
                    <>
                      <Guide />
                      <Link
                        className="pixel-button"
                        to="/practice"
                        onClick={sound.muted ? undefined : playSound}
                      >
                        Coding practice
                      </Link>
                      <Link
                        className="pixel-button"
                        to="/demo"
                        onClick={sound.muted ? undefined : playSound}
                      >
                        Try automation demo
                      </Link>
                    </>
                  )}
                </>
              )
            )}
            <PixelButton className="menu-back" onClick={back}>
              {selected && section ? 'Back to saves' : 'Back to menu'}
            </PixelButton>
          </MenuList>
        )}

        <div className="menu-hints" aria-hidden="true">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> Navigate
          </span>
          <span>
            <kbd>Enter</kbd> Select
          </span>
          {!home && (
            <span>
              <kbd>Esc</kbd> Back
            </span>
          )}
        </div>

        {action && (
          <FarmDialog
            action={action}
            onCancel={() => changeDialog(null)}
            onConfirm={confirm}
            error={error}
          />
        )}
        {backup && saves && (
          <RestoreDialog
            backup={backup}
            entries={saves.entries}
            onCancel={() => {
              clearMessages()
              setBackup(null)
            }}
            onRestore={restore}
            error={error}
          />
        )}
        {sharedOpen && shared.incoming && (
          <TitleSharedScriptDialog
            incoming={shared.incoming}
            saves={validSaves}
            onSaved={(updated) => {
              const latestSaves = readMenuSaves()
              setSaves(latestSaves)
              if (updated) {
                setSelected((current) => (current?.slot === updated.slot ? updated : current))
              } else {
                setSelected((current) => {
                  if (!current) return null
                  const refreshed = latestSaves.entries.find((e) => e.slot === current.slot)?.farm
                  return refreshed && refreshed !== 'unavailable'
                    ? { slot: current.slot, farm: refreshed }
                    : null
                })
              }
            }}
            onOpenFarm={resume}
            onTryDemo={(script) => {
              shared.dismiss()
              stageReviewedDemoScript(script)
              void navigate({ to: '/demo' })
            }}
            onClose={shared.dismiss}
          />
        )}
        <p className="sr-only" role="status">
          {notice}
        </p>
        {!action && !backup && !sharedOpen && error && <p role="alert">{error}</p>}
      </ButtonSound.Provider>
    </main>
  )
}

function CopySeed({ seed }: { seed: string }) {
  const [label, copy] = useCopy(seed, 'Copy seed')
  return (
    <PixelButton onClick={copy}>
      <span aria-live="polite">{label}</span>
    </PixelButton>
  )
}

function Guide() {
  return (
    <div className="first-delivery">
      <p className="pixel-label">First delivery · $800</p>
      <p>The local bakery needs six wheat crates by day 3.</p>
      <ol>
        <li>
          Choose <strong>Run script</strong> to cultivate row 1.
        </li>
        <li>
          <strong>Load next script</strong> and run it to finish the field. Repeat to plant wheat.
        </li>
        <li>
          Select <strong>Next day</strong>. Run the harvest script and deliver in <strong>Contracts</strong>.
        </li>
      </ol>
      <p>Practice and the demo use no save slots.</p>
    </div>
  )
}
