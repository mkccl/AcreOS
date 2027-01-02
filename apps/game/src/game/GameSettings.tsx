import {
  Bug,
  Check,
  ChevronDown,
  Code,
  Copy,
  Crosshair,
  FolderOpen,
  Info,
  LogOut,
  Monitor,
  Music,
  RotateCw,
  ShieldCheck,
  Volume2,
  VolumeX,
  type LucideIcon,
} from 'lucide-react'
import { PixelButton } from '@/components/ui/pixel-button'
import type { SaveStatus } from '@/lib/farmStore'
import { slotArt, type Slot } from '@/lib/saves'
import { useCopy } from '@/lib/useCopy'
import { DEFAULT_EVENTS, EVENT_BUYERS } from './events'
import { activeRules, formatRuleList, seasonNumber } from './seasons'
import type { useSimulation } from './useSimulation'
import './gameSettings.css'

const graphicsLabels = {
  unavailable: '3D unavailable',
  software: 'Software rendering',
  likely: 'Likely enabled',
  unknown: 'Unknown',
}

function SettingSwitch({
  icon: Icon,
  label,
  checked,
  disabled = false,
  toggle,
}: {
  icon: LucideIcon
  label: string
  checked: boolean
  disabled?: boolean
  toggle: () => void
}) {
  return (
    <button
      className="settingsRow"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={toggle}
    >
      <Icon aria-hidden="true" />
      {label}
      <span className="settingsSwitch" aria-hidden="true">
        {checked ? 'On' : 'Off'}
      </span>
    </button>
  )
}

function FarmSeed({ seed }: { seed: string }) {
  const [label, copy] = useCopy(seed, 'Copy')
  return (
    <div className="settingsFact">
      Farm seed
      <code>{seed}</code>
      <button onClick={copy} aria-label="Copy farm seed" title="Copy farm seed">
        {label === 'Copied' ? <Check /> : <Copy />}
      </button>
      <small aria-live="polite">{label !== 'Copy' && label}</small>
    </div>
  )
}

export type ExitDestination = 'menu' | 'manage'

type SettingsProps = {
  sim: Pick<
    ReturnType<typeof useSimulation>,
    'farm' | 'sound' | 'following' | 'toggleFollow' | 'acceleration' | 'running'
  >
  slot: Slot | null
  name: string
  saveStatus: SaveStatus
  developer?: () => void
  readyMade: boolean
  toggleReadyMade: () => void
  enableEvents: () => void
  reset: () => void
  retry: () => void
  recover: () => void
  exit: (destination: ExitDestination) => void
}

export function GameSettings({
  sim,
  slot,
  name,
  saveStatus,
  developer,
  readyMade,
  toggleReadyMade,
  enableEvents,
  reset,
  retry,
  recover,
  exit,
}: SettingsProps) {
  const { farm, running, sound, acceleration } = sim
  const demo = slot === null
  const season = seasonNumber(farm)
  const error = typeof saveStatus === 'object' ? saveStatus.error : null
  return (
    <>
      {error && (
        <div className="settingsRecovery">
          <div role="alert">{error} Download a copy before leaving.</div>
          <PixelButton tone="primary" onClick={recover}>
            Download recovery copy
          </PixelButton>
          <PixelButton onClick={retry}>
            <RotateCw /> Retry save
          </PixelButton>
        </div>
      )}
      <div className="settingsColumns">
        <section className="settingsControls">
          <h2>Audio</h2>
          <SettingSwitch
            icon={sound.muted ? VolumeX : Volume2}
            label="Game sound"
            checked={!sound.muted}
            toggle={() => sound.toggle('muted')}
          />
          <SettingSwitch
            icon={Music}
            label="Background music"
            checked={sound.music}
            disabled={sound.muted}
            toggle={() => sound.toggle('music')}
          />
          {sound.muted && <small>Turn on game sound to hear music.</small>}

          <h2>Camera &amp; graphics</h2>
          <SettingSwitch
            icon={Crosshair}
            label="Follow vehicle"
            checked={sim.following}
            toggle={sim.toggleFollow}
          />
          <details>
            <summary className="settingsRow">
              <Monitor />
              GPU acceleration
              <span>{acceleration ? graphicsLabels[acceleration] : 'Checking…'}</span>
              <ChevronDown />
            </summary>
            <p>
              {acceleration === 'software'
                ? 'Reduced 3D detail is active. For smoother playback, enable graphics acceleration in your browser settings if available, then restart the browser.'
                : acceleration === 'unavailable'
                  ? 'The 3D scene could not load, so the field is shown in rows.'
                  : acceleration === 'likely'
                    ? 'Your browser appears to be using a graphics processor to draw the field.'
                    : 'The browser did not identify the graphics processor. Detail adjusts automatically during play.'}
            </p>
          </details>
          {!demo && (
            <>
              <h2>Guidance</h2>
              <SettingSwitch
                icon={Code}
                label="Ready-made scripts at every step"
                checked={readyMade}
                toggle={toggleReadyMade}
              />
              <small>
                {readyMade
                  ? 'Every objective offers a finished script to load and run.'
                  : 'After two buyers, objectives for field work give you a hint and leave the script to you.'}
              </small>
            </>
          )}
          <details>
            <summary className="settingsRow">
              <ShieldCheck /> Hints &amp; privacy <ChevronDown />
            </summary>
            <p>
              Local hints stay on this device. Requesting a Gemini diagnosis shares your script,
              any saved scripts it calls, your machines and their script names, farm state, recent
              log and available field image with Google.
            </p>
          </details>
        </section>

        <section className="settingsFarm">
          <div className="settingsIdentity">
            <img src={slotArt(slot ?? 'wheat')} alt="" width="56" height="56" />
            <div>
              <h2>{name}</h2>
              <span>
                {demo ? 'Demo' : 'Season ' + season} · Day {farm.day}
              </span>
            </div>
          </div>
          {farm.seed && <FarmSeed seed={farm.seed} />}
          {!demo &&
            (farm.events ? (
              <div className="settingsFact">
                Farm events
                <span>
                  {farm.served.length < EVENT_BUYERS ? `After buyer ${EVENT_BUYERS}` : 'On'}
                  {farm.events.perSeason > DEFAULT_EVENTS && ` · ${farm.events.perSeason}/week`}
                </span>
              </div>
            ) : (
              <div className="settingsFact">
                <button disabled={running} onClick={enableEvents}>
                  Turn on farm events
                </button>
                <small>Can’t be undone</small>
              </div>
            ))}
          {season > 1 && <p>{formatRuleList(activeRules(farm))}</p>}
          {demo && (
            <p>
              Copy any scripts you want to keep before leaving. Your saved farms stay untouched.
            </p>
          )}
          <div className="settingsTools">
            {developer && (
              <button className="settingsRow" disabled={running} onClick={developer}>
                <Bug /> Developer tools
              </button>
            )}
            <button className="settingsRow" disabled={running} onClick={reset}>
              <RotateCw /> {demo ? 'Restart demo' : 'Reset farm'}
            </button>
            {running && <small>Stop the run to change farm settings.</small>}
          </div>
        </section>
      </div>
      <footer className="settingsExit">
        {(demo || error || saveStatus === 'saving') && (
          <div role="status" className={error ? 'warning' : undefined}>
            {saveStatus === 'saving' ? <RotateCw /> : <Info />}
            {demo ? 'Demo changes are temporary' : error ? 'Changes not saved' : 'Saving…'}
          </div>
        )}
        {!demo && !error && (
          <PixelButton disabled={running} onClick={() => exit('manage')}>
            <FolderOpen /> Manage save &amp; exit
          </PixelButton>
        )}
        <PixelButton tone={error ? 'danger' : 'primary'} onClick={() => exit('menu')}>
          <LogOut />
          {error
            ? 'Leave without saving'
            : running && !demo
              ? 'Stop run & quit to main menu'
              : 'Quit to main menu'}
        </PixelButton>
      </footer>
    </>
  )
}
