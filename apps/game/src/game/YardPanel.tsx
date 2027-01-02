import { Droplets, Shovel, Sprout, X } from 'lucide-react'
import type { Trade } from './Business'
import { cropInfo } from './crops'
import { hasWide, names, passMinutes, SHIFT_MINUTES, tractors, type Farm } from './farm'
import { harvesterCrops, harvesterNames, machineSpecs } from './harvesters'
import type { Language } from './language'
import { machines, visibleMachine, type Machine } from './machines'
import { implementInfo, moveMachine, spotsOf, yardOf, type Implement, type SpotInfo } from './yard'
import './yard.css'

const icons = { cultivator: Shovel, seeder: Sprout, sprayer: Droplets }

type Props = { farm: Farm; fieldId: number; busy: boolean; trade: Trade }

function SpotPicker({
  fieldId,
  busy,
  trade,
  unit,
  spots,
  at,
}: Props & { unit: Machine; spots: SpotInfo[]; at: number }) {
  return (
    <label className="spotPicker">
      <span>Parking spot</span>
      <select
        aria-label={'Parking spot for ' + unit.name}
        value={at + 1}
        disabled={busy}
        onChange={(e) => {
          const value = e.target.value
          trade(
            (f) => moveMachine(f, fieldId, unit.id, value).farm,
            `${unit.name} · Moved to spot ${value}`,
          )
        }}
      >
        {spots
          .filter((s) => s.free || s.index === at)
          .map((s) => (
            <option key={s.index} value={s.index + 1}>
              {s.index + 1}
            </option>
          ))}
      </select>
    </label>
  )
}

function toolText(farm: Farm, fieldId: number, tool: Implement) {
  const field = farm.fields[fieldId]
  return [
    implementInfo[tool],
    tool === 'seeder' && field.drill && 'The Direct drill also sows bare soil.',
    hasWide(field) && 'Wide implements cover two rows at once.',
  ]
    .filter(Boolean)
    .join(' ')
}

// Describes whatever the player clicked in the scene.
export function YardInspector({
  id,
  language,
  close,
  ...props
}: Props & { id: string; language: Language; close: () => void }) {
  const { farm, fieldId } = props
  const field = farm.fields[fieldId]
  const yard = yardOf(farm, fieldId)
  const spots = spotsOf(farm, fieldId, yard)
  const roster = machines(farm)
  const end = language === 'typescript' ? ';' : ''
  const tool = yard.tools.find((t) => t.id === id)
  const unit = tool ? undefined : visibleMachine(roster, id, fieldId)
  if (!tool && !unit) return null
  const at = tool ? tool.spot : yard.spots[id]
  const holder = tool?.holder && roster.find((m) => m.id === tool.holder)
  let title: string, kind: string, text: string, facts: string[], art
  let code = ''
  if (tool) {
    const Icon = icons[tool.tool]
    title = names[tool.tool]
    kind = 'Tractor tool'
    text = toolText(farm, fieldId, tool.tool)
    facts = [holder ? 'Attached to ' + holder.name : 'Spot ' + (at + 1)]
    art = <Icon aria-hidden="true" />
    code = `tractor.move(parking.get(${at + 1}))${end}\ntractor.attach()${end}`
  } else if (unit!.kind === 'tractor') {
    const spec = tractors[unit!.model]
    title = unit!.name
    kind = `${spec.code} tractor · ${spec.role}`
    text = 'Picks up tools from the parking yard to till, plant and water this field.'
    facts = [
      unit!.tool === 'none' ? 'No tool attached' : names[unit!.tool!] + ' attached',
      `${passMinutes({ ...field, tractor: unit!.model })} min/row`,
      `${unit!.fuel}/${unit!.tank} L`,
      `${SHIFT_MINUTES - unit!.minutes} min left`,
    ]
    art = <img src={spec.preview} alt="" />
  } else {
    const model = (unit as Extract<Machine, { kind: 'harvester' }>).model
    title = unit!.name
    kind = title === harvesterNames[model] ? 'Harvester' : harvesterNames[model]
    text =
      'Harvests ' +
      harvesterCrops(model)
        .map((c) => cropInfo[c].name.toLowerCase())
        .join(', ') +
      '.'
    facts = [
      `${machineSpecs[model].pass} min/row`,
      `${unit!.fuel}/${unit!.tank} L`,
      `${SHIFT_MINUTES - unit!.minutes} min left`,
    ]
    art = <img src={'/farm/harvesters/' + model + '.webp'} alt="" />
  }
  return (
    <aside className="yardCard glass" aria-label={title + ' details'}>
      <header>
        <span className="yardArt">{art}</span>
        <div>
          <small>{kind}</small>
          <b>{title}</b>
        </div>
        <button aria-label="Close details" title="Close details" onClick={close}>
          <X size={16} />
        </button>
      </header>
      <p>{text}</p>
      <ul>
        {facts.map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>
      {code && !holder && <pre>{code}</pre>}
      {unit &&
        (unit.parked ? (
          <SpotPicker {...props} unit={unit} spots={spots} at={at} />
        ) : (
          <small>In the field</small>
        ))}
    </aside>
  )
}

// The whole yard as a list, for keyboard users and screens without 3D.
export function YardList(props: Props) {
  const { farm, fieldId } = props
  const spots = spotsOf(farm, fieldId)
  const roster = machines(farm)
  return (
    <section className="yardList" aria-label="Parking yard">
      <div className="lineTitle">
        <h3>Parking yard · {farm.fields[fieldId].name}</h3>
      </div>
      <p>
        Any machine or tool can use any free spot. Move a parked machine here, or use{' '}
        <code>tractor.park(spot)</code> and <code>harvester.park(spot)</code> in a script.
      </p>
      <ol>
        {spots.map((spot) => {
          const unit = roster.find((m) => m.id === spot.machine)
          const Icon = spot.tool && icons[spot.tool.tool]
          return (
            <li key={spot.index} data-free={spot.free || undefined}>
              <span className="spotNumber">{spot.index + 1}</span>
              <div>
                <b>{unit?.name ?? (spot.tool ? names[spot.tool.tool] : 'Free')}</b>
                {unit && (
                  <small>
                    {spot.tool
                      ? 'Beside the ' + spot.tool.tool
                      : unit.kind === 'tractor'
                        ? unit.tool === 'none'
                          ? 'No tool attached'
                          : names[unit.tool] + ' attached'
                        : 'Harvester'}
                  </small>
                )}
                {!unit && spot.tool && <small>{toolText(farm, fieldId, spot.tool.tool)}</small>}
              </div>
              {unit ? (
                <SpotPicker {...props} unit={unit} spots={spots} at={spot.index} />
              ) : (
                Icon && <Icon size={18} aria-hidden="true" />
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
