import { useId, useState, type CSSProperties } from 'react'
import { Check, CircleAlert, Crosshair, Tractor } from 'lucide-react'
import { SECTIONS, tractorName, type Farm, type Field } from './farm'
import { cropInfo } from './market'
import { mapSections, mapSelection, rowLabel, rowReport, rowStatus, tractorPlace } from './fieldReport'
import './field-map.css'

const columns = Array.from({ length: SECTIONS }, (_, i) => i + 1)
const key = [
  ['soil', 'Soil'],
  ['tilled', 'Tilled'],
  ['growing', 'Growing'],
  ['ripe', 'Ripe'],
]

export function FieldMap({
  farm,
  field,
  busy,
  paused,
}: {
  farm: Farm
  field: Field
  busy: boolean
  paused?: boolean
}) {
  const name = useId()
  // Show the tractor's row until the player picks one, including while a script runs.
  const [picked, setPicked] = useState<number>()
  const { index: selected, following } = mapSelection(field, picked)
  const spot = tractorPlace(field)
  const report = rowReport(farm, field, selected)
  const marker = (
    <span className="mapTractor" data-left={spot.place === 'row' && !spot.right}>
      <Tractor />
    </span>
  )
  return (
    <div className="fieldMap">
      <div className="mapTop">
        <small>
          {tractorName(field)} · {spot.text}
        </small>
        <button
          className="quiet"
          aria-pressed={following}
          onClick={() => setPicked(following ? selected : undefined)}
        >
          <Crosshair /> Follow tractor
        </button>
      </div>
      <div className="mapYard" aria-hidden="true">
        <span>
          {spot.place === 'garage' && marker}
          Garage
        </span>
        <i />
        <span>
          {spot.place === 'entrance' && marker}
          Entrance
        </span>
      </div>
      <div className="mapScale" aria-hidden="true">
        <span />
        <div className="mapTrack">
          {columns.map((n) => (
            <span key={n}>{n}</span>
          ))}
        </div>
        <span>8 m sections</span>
      </div>
      <fieldset>
        <legend className="sr-only">{field.name} rows</legend>
        {field.rows.map((row, i) => {
          const status = rowStatus(field, row, farm.day)
          // A partly planted row already has its seed locked in.
          const crop = row.crop ?? row.progress?.seed
          return (
            <label className="mapRow" key={i}>
              <input
                type="radio"
                name={name}
                checked={selected === i}
                aria-label={rowLabel(field, i, farm.day)}
                onChange={() => setPicked(i)}
                // Pin the tractor's row too, although it is already checked.
                onClick={() => setPicked(i)}
              />
              <b aria-hidden="true">{i + 1}</b>
              <span className="mapTrack" aria-hidden="true">
                {mapSections(row, farm.day, field.irrigation).map(({ state, worked, gap }, n) => (
                  <span key={n} data-ground={state} data-gap={gap}>
                    {worked ? (
                      <Check />
                    ) : state === 'growing' ? (
                      <img src="/menu/sprout.svg" alt="" />
                    ) : (
                      state === 'ripe' && <img src={'/menu/' + row.crop + '.svg'} alt="" />
                    )}
                  </span>
                ))}
              </span>
              <span className="mapStatus" aria-hidden="true">
                {crop && <img src={'/menu/' + crop + '.svg'} alt="" />}
                <span>
                  {crop && <span className="mapCrop">{cropInfo[crop].name} · </span>}
                  <span className={status.dry ? 'warning' : undefined}>{status.text}</span>
                  {status.moisture && ' · ' + status.moisture}
                </span>
              </span>
            </label>
          )
        })}
        {spot.place === 'row' && (
          <div
            className="mapLane"
            aria-hidden="true"
            style={
              {
                '--row': spot.row + (spot.pair ? 0.5 : 0),
                '--at': spot.position / SECTIONS,
              } as CSSProperties
            }
          >
            <span />
            <div className="mapTrack">
              <div>{marker}</div>
            </div>
          </div>
        )}
      </fieldset>
      <div className="mapKey" aria-hidden="true">
        {key.map(([state, label]) => (
          <span key={state}>
            <i data-ground={state} />
            {label}
          </span>
        ))}
        <span>
          <Check />
          Worked
        </span>
        <span>
          <i data-gap="true" />
          Gap
        </span>
      </div>
      <section className="mapReport" aria-labelledby={name + 'row'}>
        <div className="lineTitle">
          <h4 id={name + 'row'}>{report.title}</h4>
          <span className={report.status.dry ? 'warning' : undefined}>{report.status.text}</span>
        </div>
        {report.facts.map((fact) => (
          <p key={fact}>{fact}</p>
        ))}
        {report.steps.length > 0 && (
          <>
            <h5>
              {report.goal}
              {!report.blocker && ' · ' + report.minutes + ' min'}
            </h5>
            <ol>
              {report.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </>
        )}
        {report.blocker && (
          <p className="warning">
            <CircleAlert /> {report.blocker}
          </p>
        )}
        {busy && report.steps.length > 0 && (
          <p>
            {paused ? 'Playback is paused.' : 'A script is running.'} These directions update after
            each completed section.
          </p>
        )}
      </section>
    </div>
  )
}
