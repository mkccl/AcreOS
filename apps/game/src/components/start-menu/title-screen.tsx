import { Link, useNavigate } from '@tanstack/react-router'
import { ExternalLink } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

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
import { linkedScript, readJobHash } from '@/game/scriptReferences'
import { replaceBrowserHash, stageReviewedDemoScript } from '@/game/scriptShare'
import { TitleSharedScriptDialog, useSharedScriptHash } from '@/game/SharedScriptDialog'
import { backupFilename, createBackup, prepareRestore, restoreBackup } from '@/lib/backups'
import type { FarmStore } from '@/lib/farmStore'
import { readMenuSaves, slotLabel, type SavedFarm, type Slot, type Farm } from '@/lib/saves'
import { changelogUrl, useUnreadChangelog } from '@/lib/useChangelog'
import { useCopy } from '@/lib/useCopy'
import { useSoundSettings } from '@/lib/useSoundSettings'
import { AccountBadge, AccountPanel, NewGameOptions, useAccount } from './account'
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
  account: 'Cloud saves',
}

type TitleScreenProps = {
  initialSave: { slot: Slot; session?: string } | null
  onPlay: (save: SavedFarm & { store: FarmStore }, tutorial: boolean) => void
}

export function TitleScreen(props: TitleScreenProps) {
  const auth = useAccount()
  // Keep the New Game flow open when signing in replaces the guest menu.
  const [newGame, setNewGame] = useState(false)
  const key = auth.account ? (auth.store.player?.session ?? 'guest') : 'loading'
  return <Menu key={key} {...props} auth={auth} newGame={newGame} setNewGame={setNewGame} />
}

function Menu({
  initialSave,
  onPlay,
  auth,
  newGame,
  setNewGame,
}: TitleScreenProps & {
  auth: ReturnType<typeof useAccount>
  newGame: boolean
  setNewGame: (open: boolean) => void
}) {
  const { store } = auth
  const menu = useRef<HTMLElement>(null)
  const [writing, setWriting] = useState(false)
  const busy = writing || auth.changing
  const navigate = useNavigate()
  const [page, setPage] = useState<Exclude<keyof typeof sections, 'new'> | null>(null)
  const [offline, setOffline] = useState(false)
  const section = newGame && auth.account ? 'new' : page
  const choosingMode = section === 'new' && !store.player && !offline
  const [saves, setSaves] = useState(() => auth.account && readMenuSaves(store.read))
  const [selected, setSelected] = useState<SavedFarm | null>(() => {
    // Only the first menu after leaving the game should open its details.
    if (newGame || !auth.initial || !initialSave || initialSave.session !== store.player?.session)
      return null
    const farm = saves?.entries.find(({ slot }) => slot === initialSave.slot)?.farm
    return farm && farm !== 'unavailable' ? { slot: initialSave.slot, farm } : null
  })
  const [action, setAction] = useState<FarmAction | null>(null)
  const [backup, setBackup] = useState<Farm | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const shared = useSharedScriptHash()
  const sound = useSoundSettings()
  const playSound = useMenuSound()
  const changelog = useUnreadChangelog()

  useEffect(() => {
    if (!auth.account || store.player) return
    const refresh = () => setSaves(readMenuSaves(store.read))
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [store, auth.account])

  // Local links select an existing job only. Game consumes the hash once ready.
  useEffect(() => {
    if (!saves || busy) return
    function openLinkedFarm() {
      const link = readJobHash(window.location.hash)
      if (!link) return
      const entry = saves?.entries.find((item) => item.slot === link.slot)
      const farm = entry?.farm
      if (
        entry && farm && farm !== 'unavailable' &&
        linkedScript(farm.progress?.programs ?? [], link.machineId, link.scriptId)
      ) {
        onPlay({ slot: entry.slot, farm, store }, false)
      } else {
        replaceBrowserHash('')
        setError('This script link needs the original saved farm and vehicle.')
      }
    }
    openLinkedFarm()
    window.addEventListener('hashchange', openLinkedFarm)
    return () => window.removeEventListener('hashchange', openLinkedFarm)
  }, [saves, busy, onPlay, store])

  function clearMessages() {
    setError(null)
    setNotice(null)
  }

  function openSection(next: keyof typeof sections | null) {
    clearMessages()
    setNewGame(next === 'new')
    setPage(next === 'new' ? null : next)
    setOffline(false)
  }

  function changeDialog(next: FarmAction | null) {
    clearMessages()
    setAction(next)
  }

  function back() {
    clearMessages()
    if (selected) setSelected(null)
    else if (offline) setOffline(false)
    else openSection(null)
  }

  async function save(slot: Slot, previous: Farm | null, next: Farm | null) {
    if (busy) return
    setWriting(true)
    try {
      await store.write(slot, previous, next)
    } catch (e) {
      setError(
        store.player
          ? (e as Error).message
          : 'Couldn’t update this save. Check browser storage and reload to try again.',
      )
      return
    } finally {
      setWriting(false)
    }
    // A sign-out in another tab replaces this menu. A late response must
    // never reopen the previous player's farm.
    if (!menu.current) return
    changeDialog(null)
    if (next && action?.kind !== 'rename') {
      onPlay({ slot, farm: next, store }, action?.kind === 'create')
    } else {
      setSaves(readMenuSaves(store.read))
      setSelected(next && { slot, farm: next })
      if (!next) openSection(null)
    }
  }

  function resume({ slot, farm }: SavedFarm) {
    save(slot, farm, { ...farm, lastPlayedAt: Date.now() })
  }

  function exportFarm({ slot, farm }: SavedFarm) {
    clearMessages()
    try {
      const filename = backupFilename(farm)
      downloadBackup(createBackup(slot, farm, store.read), filename)
      setNotice(`Download started: ${filename}`)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function restore(slot: Slot, keepSchedules: boolean) {
    if (!backup || busy) return
    setWriting(true)
    clearMessages()
    try {
      const farm = store.player
        ? prepareRestore(backup, keepSchedules)
        : restoreBackup(slot, backup, keepSchedules)
      if (store.player) await store.write(slot, null, farm)
      const scheduled =
        farm.progress?.programs?.some((p) => p.fields.length || p.enabled) ||
        Object.values(farm.progress?.farm.fleet ?? {}).some((log) => log.morning !== undefined)
      setBackup(null)
      // Stop at the farm panel. Only the player opens the farm.
      setSelected({ slot, farm })
      const destination = section === 'account' ? 'Farm copied to your account.' : 'Farm restored.'
      setNotice(
        scheduled
          ? destination + ' Scheduled work runs when the next day starts.'
          : destination + ' No scripts are scheduled.',
      )
    } catch (e) {
      setError((e as Error).message)
    }
    setWriting(false)
    setSaves(readMenuSaves(store.read))
  }

  function confirm(name: string, seed: string, events?: number) {
    if (!action) return
    const { slot, farm, kind } = action
    const now = Date.now()
    if (kind === 'create') {
      const farm = { name, createdAt: now, lastPlayedAt: now, seed, events }
      save(slot, null, farm)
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
  const canSignIn = auth.failed || (auth.account && !auth.account.player && !!auth.account.google)
  const pickingSlot = section === 'load' || (section === 'new' && !choosingMode)
  const home = !section && !selected
  const sharedOpen = shared.incoming !== null && saves !== undefined

  return (
    <main ref={menu} className="title-screen" aria-busy={busy || !saves} inert={busy}>
      <div className="fireflies" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
      </div>
      {!saves && (
        <p className="account-loading" role="status">
          Checking saves…
        </p>
      )}
      <ButtonSound.Provider value={sound.muted ? null : playSound}>
        {home ? (
          <section className="main-menu" aria-label="Main menu" inert={!saves}>
            <h1>
              <img className="wordmark" src="/menu/acreos.svg" alt="AcreOS" />
            </h1>
            <MenuList className="menu-choices" dialogOpen={sharedOpen || busy || !saves}>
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
                disabled={!canCreate && !canSignIn}
                onClick={() => openSection('new')}
              >
                New Game
                {saves && !canCreate && !canSignIn && !unavailable && <small>All slots full</small>}
              </PixelButton>
              <PixelButton className="menu-choice" onClick={() => openSection('load')}>
                Load Game
              </PixelButton>
              <Link
                className="menu-choice"
                to="/debug"
                onClick={sound.muted ? undefined : playSound}
              >
                Debug with Gemini
              </Link>
              <Link
                className="menu-choice"
                to="/challenges"
                onClick={sound.muted ? undefined : playSound}
              >
                Challenges
              </Link>
              <Link
                className="menu-choice"
                to="/practice"
                onClick={sound.muted ? undefined : playSound}
              >
                Coding practice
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
              {!sharedOpen && <AccountBadge auth={auth} onOpen={() => openSection('account')} />}
              <nav className="project-links" aria-label="About AcreOS">
                <a
                  href={changelogUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={changelog.unread ? 'Changelog, new updates' : undefined}
                  onClick={changelog.markSeen}
                  onAuxClick={(event) => event.button === 1 && changelog.markSeen()}
                >
                  {changelog.unread && <span className="unread-dot" aria-hidden="true" />}
                  Changelog
                  <ExternalLink size={16} aria-hidden="true" />
                </a>
                <a
                  href="https://github.com/mkccl/AcreOS/tree/main"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  View source on GitHub
                  <ExternalLink size={16} aria-hidden="true" />
                </a>
                <a
                  href="https://cerebralvalley.ai/e/gemini-new-year-hackathon"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Built for the Gemini New Year Virtual Hackathon
                  <ExternalLink size={16} aria-hidden="true" />
                </a>
              </nav>
            </MenuList>
            {unavailable && (
              <p role="alert">
                Couldn’t read one or more {store.player ? 'cloud' : 'browser'} saves.
              </p>
            )}
          </section>
        ) : (
          <MenuList
            key={selected ? 'farm' : choosingMode ? 'mode' : section}
            className="game-panel menu-panel"
            onBack={back}
            dialogOpen={busy || action !== null || backup !== null || sharedOpen}
          >
            {selected ? (
              <>
                <span className="pixel-label">
                  {store.player && 'Cloud · '}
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
                  {choosingMode && (
                    <NewGameOptions
                      auth={auth}
                      canCreate={!!canCreate}
                      unavailable={!!unavailable}
                      playOffline={() => setOffline(true)}
                    />
                  )}
                  {pickingSlot && section === 'new' && !canCreate && (
                    <>
                      <p>
                        No {store.player ? 'cloud' : 'browser'} slots are available. Open Load Game
                        to manage your farms.
                      </p>
                      <PixelButton onClick={() => openSection('load')}>Load Game</PixelButton>
                    </>
                  )}
                  {pickingSlot && (section === 'load' || canCreate) && saves && (
                    <SavePicker
                      creating={section === 'new'}
                      cloud={!!store.player}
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
                  {section === 'account' && store.player && (
                    <AccountPanel
                      player={store.player}
                      full={!canCreate}
                      onCopy={setBackup}
                      auth={auth}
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
              {selected && section
                ? section === 'account'
                  ? 'Back to cloud saves'
                  : 'Back to saves'
                : offline
                  ? 'Back'
                  : 'Back to menu'}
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
            busy={busy}
            onCancel={() => changeDialog(null)}
            onConfirm={confirm}
            error={error}
          />
        )}
        {backup && saves && (
          <RestoreDialog
            backup={backup}
            busy={busy}
            copyTo={section === 'account' ? store.player?.email : undefined}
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
            store={store}
            onSaved={(updated) => {
              const latestSaves = readMenuSaves(store.read)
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
      <p>Practice and demos use no save slots.</p>
    </div>
  )
}
