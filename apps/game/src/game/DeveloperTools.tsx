import { ArrowLeft, Coins, Fuel, Gauge, House, Plus, ScanLine } from 'lucide-react'
import { developerFunds, developerUpgrades, type DeveloperAction } from '../lib/account'
import { slotLabel, type Slot } from '../lib/saves'
import { clockTime, gear, money, TANK_LITRES, type Field } from './farm'

const icons = { turbo: Gauge, sensor: ScanLine, greenhouse: House }

export function DeveloperTools({
  slot,
  name,
  balance,
  field,
  apply,
  back,
}: {
  slot: Slot
  name: string
  balance: number
  field: Field
  apply: (action: DeveloperAction, message: string) => void
  back: () => void
}) {
  return (
    <div className="developerTools">
      <p>
        Changes save immediately to{' '}
        <strong>
          {name} · {slotLabel(slot)}
        </strong>
        . Use a separate slot for a regular playthrough.
      </p>
      <div className="detail">
        <Coins /> Balance <span>{money(balance)}</span>
      </div>
      <button
        className="example"
        onClick={() => apply('funds', 'Added ' + money(developerFunds) + ' in developer funds.')}
      >
        <Plus /> Add {money(developerFunds)}
      </button>
      <div className="detail">
        <Fuel /> {field.name}
        <span>
          {clockTime(field.minutes)} · {field.fuel} L
        </span>
      </div>
      <button
        className="example"
        disabled={field.minutes === 0 && field.fuel === TANK_LITRES}
        onClick={() => apply('refresh', field.name + ' refueled and reset to 06:00.')}
      >
        <Gauge /> Refill tank &amp; restart shift
      </button>
      {developerUpgrades.map((key) => {
        const Icon = icons[key]
        const label = gear[key].name
        const enabled = field[key]
        return (
          <button
            key={key}
            className="example"
            aria-pressed={enabled}
            onClick={() =>
              apply(key, label + (enabled ? ' off' : ' on') + ' at ' + field.name + '.')
            }
          >
            <Icon /> {label}
            <span aria-hidden="true">{enabled ? 'On' : 'Off'}</span>
          </button>
        )
      })}
      <button className="example" onClick={back}>
        <ArrowLeft /> Back to Settings
      </button>
    </div>
  )
}
