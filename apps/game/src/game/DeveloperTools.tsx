import { useState } from 'react'
import { ArrowLeft, ChevronRight, CloudRain, RotateCcw, Save, Snowflake, Wind } from 'lucide-react'
import {
  developerFunds,
  developerUpgrades,
  presets,
  type DeveloperAction,
  type Preset,
} from '../lib/account'
import { slotLabel, type Slot } from '../lib/saves'
import {
  clockTime,
  gear,
  MAX_PROGRAMS,
  money,
  TANK_LITRES,
  type Farm,
  type Field,
  type Program,
  type RunLimits,
} from './farm'
import { calendar, cropInfo, crops, seasons, type Crop } from './crops'
import { processing } from './industry'
import { room } from './logistics'
import { findStressRoutine } from './stressRoutine'

const scenarios: Record<Preset, [string, string]> = {
  fresh: ['Fresh start', 'Day one, six rows, $1,250 and the bakery order.'],
  early: ['Early game', 'Two fields, basic upgrades and $5,000.'],
  mid: ['Mid game', 'Three fields, five plants, a running flour batch and $25,000.'],
  late: ['Late game', 'Three farms, all equipment and buyers, and $100,000.'],
  stress: ['Stress test', '84 growing rows with a harvest routine on all seven tractors.'],
}
const sections = ['Farm', 'Time', 'Resources', 'Presets'] as const
const titleCase = (label: string) => label[0].toUpperCase() + label.slice(1)
const weatherIcons = { rain: CloudRain, frost: Snowflake, gale: Wind }
type Confirmation = { action: DeveloperAction; title: string; detail: string }

export function DeveloperTools({
  slot,
  name,
  farm,
  field,
  limits,
  checkpointDay,
  programs,
  apply,
  back,
}: {
  slot: Slot
  name: string
  farm: Farm
  field: Field
  limits?: RunLimits
  checkpointDay?: number
  programs: Program[]
  apply: (action: DeveloperAction, message: string) => void
  back: () => void
}) {
  const [section, setSection] = useState<(typeof sections)[number]>('Farm')
  const [confirm, setConfirm] = useState<Confirmation>()
  const [amount, setAmount] = useState('')
  const [crop, setCrop] = useState<Crop>('wheat')
  const free = room(farm, 0)
  const batches = Object.values(farm.plants).reduce((sum, plant) => sum + processing(plant), 0)
  const { season, seasonDay } = calendar(farm.day, farm.seed)

  function ask(action: DeveloperAction, title: string, detail: string) {
    setConfirm({ action, title, detail })
  }
  function toggle(action: DeveloperAction, label: string, enabled: boolean) {
    return (
      <button
        key={label}
        className="example"
        aria-pressed={enabled}
        onClick={() => apply(action, label + (enabled ? ' off.' : ' on.'))}
      >
        {label}
        <span aria-hidden="true">{enabled ? 'On' : 'Off'}</span>
      </button>
    )
  }

  if (confirm)
    return (
      <div className="developerTools">
        <h3>{confirm.title}?</h3>
        <p>{confirm.detail}</p>
        <p>
          Applies to {name} · {slotLabel(slot)}.
        </p>
        <div className="devActions">
          <button autoFocus onClick={() => setConfirm(undefined)}>
            Cancel
          </button>
          <button
            className="danger"
            onClick={() => {
              setConfirm(undefined)
              apply(confirm.action, confirm.title + ' · Done')
            }}
          >
            {confirm.title}
          </button>
        </div>
      </div>
    )

  return (
    <div className="developerTools">
      <div className="ledger">
        <b>
          {name} · {slotLabel(slot)}
        </b>
        Day {farm.day} · {money(farm.balance)}
      </div>
      <small>Changes save immediately. Keep a checkpoint to undo them.</small>
      <div className="devActions">
        <button
          onClick={() =>
            checkpointDay
              ? ask(
                  'checkpoint',
                  'Replace checkpoint',
                  'This replaces the day ' +
                    checkpointDay +
                    ' checkpoint with the current farm and scripts.',
                )
              : apply('checkpoint', 'Checkpoint saved for day ' + farm.day + '.')
          }
        >
          <Save size={15} /> Save checkpoint
        </button>
        <button
          disabled={!checkpointDay}
          onClick={() =>
            ask(
              'restore',
              'Restore checkpoint',
              'Replace this farm, scripts, drafts and schedules with the saved copy from day ' +
                checkpointDay +
                '.',
            )
          }
        >
          <RotateCcw size={15} />{' '}
          {checkpointDay ? 'Restore day ' + checkpointDay : 'Restore checkpoint'}
        </button>
      </div>
      <div className="devSections" role="group" aria-label="Developer tools sections">
        {sections.map((key) => (
          <button key={key} aria-pressed={key === section} onClick={() => setSection(key)}>
            {key}
          </button>
        ))}
      </div>
      {section === 'Farm' && (
        <>
          <h3>Progression</h3>
          <button
            className="example"
            onClick={() =>
              ask(
                'unlock',
                'Unlock everything',
                'Add all farms, tractors, buildings, upgrades and buyers. Every field expands to 12 rows.',
              )
            }
          >
            Unlock everything <ChevronRight />
          </button>
          <button
            className="example"
            onClick={() =>
              ask(
                'buyers',
                'Unlock all buyers',
                'Add required farms, plants and storage, count the prerequisite deliveries and clear buyer cooldowns. Your active order stays in place.',
              )
            }
          >
            Unlock all buyers <ChevronRight />
          </button>
          <button
            className="example"
            onClick={() => apply('expand', 'All fields now have 12 rows.')}
          >
            Max out fields <span>12 rows each</span>
          </button>
          <button className="example" onClick={() => apply('grow', 'All growing crops are ripe.')}>
            Ripen all growing crops
          </button>
          <button
            className="example"
            onClick={() =>
              ask(
                'clear',
                'Clear all fields',
                'Remove crops and partial work on every field. Keep equipment, storage and field sizes.',
              )
            }
          >
            Clear all fields <ChevronRight />
          </button>
          <button
            className="example danger"
            onClick={() =>
              ask(
                'reset',
                'Reset map',
                'Restart this season on day one. Keep scripts and editor drafts, clear schedules and remove purchases.',
              )
            }
          >
            Reset map <ChevronRight />
          </button>
          <h3>{field.name}</h3>
          {developerUpgrades.map((key) => toggle(key, gear[key].name, field[key]))}
        </>
      )}
      {section === 'Time' && (
        <>
          <h3>
            Day {farm.day} · {season}, day {seasonDay}
          </h3>
          <small>
            Time jumps apply overnight costs, growth and deadlines. Scheduled scripts stay paused.
          </small>
          <div className="devActions">
            {([1, 7, 30] as const).map((days) => (
              <button
                key={days}
                onClick={() => apply({ days }, 'Advanced to day ' + (farm.day + days) + '.')}
              >
                +{days} {days === 1 ? 'day' : 'days'}
              </button>
            ))}
          </div>
          <h3>Jump to the next start of</h3>
          <div className="devActions">
            {seasons.map((season) => (
              <button
                key={season}
                onClick={() => apply({ season }, 'Advanced to the start of ' + season + '.')}
              >
                {titleCase(season)}
              </button>
            ))}
          </div>
          <h3>Force weather &amp; advance one night</h3>
          <div className="devActions">
            {(['rain', 'frost', 'gale'] as const).map((weather) => {
              const Icon = weatherIcons[weather]
              return (
                <button
                  key={weather}
                  onClick={() => apply({ weather }, 'Applied ' + weather + ' overnight.')}
                >
                  <Icon size={16} /> {titleCase(weather)}
                </button>
              )
            })}
          </div>
        </>
      )}
      {section === 'Resources' && (
        <>
          <h3>Cash</h3>
          <button
            className="example"
            onClick={() =>
              apply('funds', 'Added ' + money(developerFunds) + ' in developer funds.')
            }
          >
            Add {money(developerFunds)}
          </button>
          <form
            className="devActions"
            onSubmit={(event) => {
              event.preventDefault()
              apply({ balance: Number(amount) }, 'Balance set to ' + money(Number(amount)) + '.')
              setAmount('')
            }}
          >
            <input
              required
              type="number"
              min="0"
              max="999999999"
              step="1"
              aria-label="Exact balance"
              placeholder="Whole dollars"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
            <button type="submit">Set balance</button>
          </form>
          <h3>Home storage · {free} free</h3>
          <div className="devActions">
            <select
              aria-label="Crop to add"
              value={crop}
              onChange={(event) => setCrop(event.target.value as Crop)}
            >
              {crops.map((key) => (
                <option key={key} value={key}>
                  {cropInfo[key].name}
                </option>
              ))}
            </select>
            <button
              disabled={!free}
              onClick={() =>
                apply({ crop }, 'Added ' + free + ' crates of ' + cropInfo[crop].name + '.')
              }
            >
              Fill storage
            </button>
          </div>
          <button
            className="example"
            disabled={!batches}
            onClick={() => apply('finish', 'All queued batches are complete.')}
          >
            Finish production <span>{batches} queued</span>
          </button>
          <h3>Fleet</h3>
          {toggle('fuel', 'Unlimited fuel', !!limits?.fuel)}
          {toggle('shift', 'Unlimited shift time', !!limits?.shift)}
          <button
            className="example"
            disabled={field.minutes === 0 && field.fuel === TANK_LITRES}
            onClick={() => apply('refresh', field.name + ' refueled and reset to 06:00.')}
          >
            Refill &amp; restart {field.name}{' '}
            <span>
              {clockTime(field.minutes)} · {field.fuel} L
            </span>
          </button>
        </>
      )}
      {section === 'Presets' && (
        <>
          <p>
            Keep scripts and drafts. Replace the farm and clear existing schedules and season
            history.
          </p>
          {presets.map((preset) => {
            const [title, detail] = scenarios[preset]
            const full =
              preset === 'stress' && programs.length >= MAX_PROGRAMS && !findStressRoutine(programs)
            return (
              <button
                key={preset}
                className="listing"
                disabled={full}
                onClick={() =>
                  ask(
                    { preset },
                    'Load ' + title.toLowerCase(),
                    detail +
                      ' Replaces your farm and season history. Keeps your scripts and resets schedules.',
                  )
                }
              >
                <span className="listingBody">
                  <b>{title}</b>
                  <small>{full ? 'Free a script slot for the fleet routine first.' : detail}</small>
                </span>
                <ChevronRight />
              </button>
            )
          })}
        </>
      )}
      <button className="link" onClick={back}>
        <ArrowLeft /> Back to Settings
      </button>
    </div>
  )
}
