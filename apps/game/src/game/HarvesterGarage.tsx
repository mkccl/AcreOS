import { useState } from 'react'
import { ArrowRight, Clock3, Fuel, Play, Store, Wrench } from 'lucide-react'
import type { BusinessProps } from './Business'
import { cropInfo } from './crops'
import { assignHarvester, canDispatch, money, SHIFT_MINUTES } from './farm'
import {
  isHarvester,
  harvesterNames,
  harvesterIds,
  harvesterCrops,
  machineLog,
  machineSpecs,
  serviceInterval,
  serviceMinutes,
  serviceCost,
  bayTravel,
} from './harvesters'
import type { Language } from './language'
import { member } from './pythonValues'
import { harvesterId } from './machines'
import type { Program } from './farm'
import { YardList } from './YardPanel'
import { yardOf } from './yard'
import './harvesterGarage.css'

type Props = BusinessProps & {
  programs: Program[]
  manage: (id: string) => void
  initial?: string
  language: Language
  choose: (id: number) => void
  dispatch: (source: string) => void
  load: (source: string) => void
}

export function HarvesterGarage({
  programs,
  manage,
  farm,
  field,
  busy,
  trade,
  open,
  language,
  choose,
  dispatch,
  load,
  initial,
}: Props) {
  const [selected, select] = useState(() =>
    initial && isHarvester(initial)
      ? initial
      : (farm.ownedHarvesters.find((kind) =>
          field.rows.some(
            (r) => r.state === 'ripe' && r.crop && harvesterCrops(kind).includes(r.crop),
          ),
        ) ?? 'grain'),
  )
  const kind = farm.ownedHarvesters.includes(selected) ? selected : 'grain'
  const log = machineLog(farm.fleet, kind)
  const spec = machineSpecs[kind]
  const crops = harvesterCrops(kind)
  const ripe = field.rows.filter(
    (row) => row.crop && crops.includes(row.crop) && row.state === 'ripe' && !row.progress?.care,
  )
  const targets = crops.filter((c) => ripe.some((row) => row.crop === c))
  const script = (targets.length ? targets : crops)
    .map((c) => 'farm.harvest(Crop.' + member(c) + ')' + (language === 'typescript' ? ';' : ''))
    .join('\n')
  const left = SHIFT_MINUTES - log.minutes
  const fits = ripe.some((row) => canDispatch(farm, row))
  const name = farm.machineNames?.[harvesterId(kind)] ?? harvesterNames[kind]
  const yard = farm.parking && yardOf(farm, field.id)
  const assigned = log.morning === undefined ? undefined : farm.fields[log.morning]
  const plan =
    assigned && programs.find((p) => p.role === 'field' && p.fields.includes(assigned.id))
  return (
    <div className="machineGarage">
      <div className="lineTitle">
        <h3>Primary harvesters · {farm.ownedHarvesters.length}</h3>
        <button
          className="smallButton"
          onClick={() =>
            open('shop', harvesterIds.find((k) => !farm.ownedHarvesters.includes(k)) ?? kind)
          }
        >
          <Store /> Shop
        </button>
      </div>
      <div className="bayStrip" role="group" aria-label="Select harvester">
        {harvesterIds
          .filter((k) => farm.ownedHarvesters.includes(k))
          .map((k) => (
            <button
              key={k}
              aria-pressed={kind === k}
              title={harvesterNames[k]}
              onClick={() => select(k)}
            >
              <img src={'/farm/harvesters/' + k + '.webp'} alt="" />
              <span>
                {yard
                  ? 'Spot ' + (yard.spots[harvesterId(k)] + 1)
                  : 'Bay ' + String(harvesterIds.indexOf(k) + 1).padStart(2, '0')}
              </span>
              <b>{farm.machineNames?.[harvesterId(k)] ?? harvesterNames[k]}</b>
            </button>
          ))}
      </div>
      <section className="machinePanel">
        <div className="machineProfile">
          <img src={'/farm/harvesters/' + kind + '.webp'} alt="" />
          <div>
            <h2>{name}</h2>
            <p>{crops.map((c) => cropInfo[c].name).join(' · ')}</p>
            <small>
              {spec.pass} min and {spec.fuel} L per 40 m row · {bayTravel} min each way
            </small>
          </div>
        </div>
        <div className="machineGauges">
          <div>
            <Clock3 />
            Shift left<b>{left} min</b>
            <meter min={0} max={SHIFT_MINUTES} value={left} aria-label="Shift remaining" />
          </div>
          <div>
            <Fuel />
            Fuel
            <b>
              {log.fuel} / {spec.tank} L
            </b>
            <meter min={0} max={spec.tank} value={log.fuel} aria-label="Fuel remaining" />
          </div>
          <div>
            <Wrench />
            Service in
            <b>
              {log.metres && !(log.metres % serviceInterval)
                ? 0
                : serviceInterval - (log.metres % serviceInterval)}{' '}
              m
            </b>
            <small>{log.metres} m total</small>
          </div>
        </div>
        <div className="dispatchLine">
          <label>
            Send to
            <select
              value={field.id}
              disabled={busy}
              onChange={(e) => choose(Number(e.target.value))}
            >
              {farm.fields.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          <button
            className="primary smallButton"
            disabled={busy || !fits}
            onClick={() => dispatch(script)}
          >
            <Play /> Harvest {ripe.length} {ripe.length === 1 ? 'row' : 'rows'}
          </button>
          <button className="smallButton" disabled={busy} onClick={() => load(script)}>
            Load script
          </button>
          <button className="link" onClick={() => manage(harvesterId(kind))}>
            Machine scripts &amp; extra units <ArrowRight />
          </button>
        </div>
        {!ripe.length && <small>No matching ripe rows on {field.name}.</small>}
        {!!ripe.length && !fits && (
          <small>
            Not enough shift time for a row and the return trip. Advance a day to run again.
          </small>
        )}
        <div className="dispatchLine">
          <label>
            Every morning at 06:00
            <select
              value={log.morning ?? ''}
              disabled={busy}
              onChange={(e) => {
                const id = e.target.value === '' ? undefined : Number(e.target.value)
                trade(
                  (f) => assignHarvester(f, kind, id),
                  name +
                    (id === undefined
                      ? ' · Manual control'
                      : ' · Every morning on ' + farm.fields[id].name),
                )
              }}
            >
              <option value="">Manual only</option>
              {farm.fields.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          <button className="link" onClick={() => open('programs')}>
            Schedules <ArrowRight />
          </button>
        </div>
        <small>
          {plan
            ? 'Automatic collection is paused while “' +
              plan.name +
              '” controls ' +
              assigned!.name +
              '.'
            : assigned
              ? 'Collects all matching ripe rows on ' +
                assigned.name +
                ' before the tractor starts.'
              : 'Assign a field to harvest automatically before tractor scripts run.'}{' '}
          The machine returns to its parking spot after each trip.
        </small>
      </section>
      <p>
        Operating costs today · {money(log.cost)} for this machine. Fuel is included until you
        supply three buyers, then costs $1/L per full row. Tanks refill at dawn. Refuelling during a
        shift takes 12 minutes. Automatic service costs {money(serviceCost)} and takes{' '}
        {serviceMinutes} minutes after each {serviceInterval} m. Charges settle overnight with seed
        money protected.
      </p>
      {yard && <YardList farm={farm} fieldId={field.id} busy={busy} trade={trade} />}
    </div>
  )
}
