import { useId, useState, type CSSProperties } from 'react'
import { Check, CircleAlert, Crosshair, Tractor } from 'lucide-react'
import { currentRow, SECTIONS, type Farm, type Field, type Step } from './farm'
import { primaryName } from './machines'
import { cropInfo } from './market'
import { mapSections, mapSelection, rowLabel, rowReport, rowStatus, tractorPlace } from './fieldReport'
import { highlightedRows } from './rowHighlights'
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
  trip,
  fromGarage,
}: {
  farm: Farm
  field: Field
  busy: boolean
  paused?: boolean
  trip?: string
  fromGarage?: boolean
}) {
  const name = useId()
  // Show the tractor's row until the player picks one, including while a script runs.
  const [picked, setPicked] = useState<number>()
  const { index: selected, following } = mapSelection(field, picked)
  const spot = tractorPlace(field)
  const report = rowReport(farm, field, selected, fromGarage)
  const marker = (
    <span className="mapTractor" data-left={spot.place === 'row' && !spot.right}>
      <Tractor />
    </span>
  )
  return (
    <div className="fieldMap">
      <div className="mapTop">
        <small>
          {primaryName(farm, field)} · {trip ?? spot.text}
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
          {trip ? 'Shuttle route' : 'Parking'}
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
            <span key={n}>C{n}</span>
          ))}
        </div>
        <span>8 m sections</span>
      </div>
      <fieldset>
        <legend className="sr-only">{field.name} rows</legend>
        {field.rows.map((row, i) => {
          const status = rowStatus(field, row, farm)
          // A partly planted row already has its seed locked in.
          const crop = row.crop ?? row.progress?.seed
          return (
            <label className="mapRow" key={i}>
              <input
                type="radio"
                name={name}
                checked={selected === i}
                aria-label={rowLabel(field, i, farm)}
                onChange={() => setPicked(i)}
                // Pin the tractor's row too, although it is already checked.
                onClick={() => setPicked(i)}
              />
              <b aria-hidden="true">R{i + 1}</b>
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
        {report.remaining > 0 && (
          <p>
            {report.remaining}/{SECTIONS} sections remaining
            {!report.blocker && ` · Est. ${report.minutes} min`}
          </p>
        )}
        {report.blocker && (
          <p className="warning">
            <CircleAlert /> {report.blocker}
          </p>
        )}
        {busy && report.remaining > 0 && (
          <p>{paused ? 'Playback is paused.' : 'A script is running.'}</p>
        )}
      </section>
    </div>
  )
}

// Without WebGL, show the same tiles as the field map, including gaps in partial passes.
export function FieldTable({
  field,
  farm,
  task,
  coachRows,
}: {
  field: Field
  farm: Farm
  task?: Step
  coachRows?: readonly number[]
}) {
  const marked = highlightedRows(coachRows, field.rows.length)
  const moving = task?.kind === 'move' && currentRow(task.vehicle?.to ?? task.state.fields[field.id])
  return (
    <div className="rows">
      <table aria-label={field.name + ' tile grid'}>
        <thead>
          <tr>
            <th scope="col">Row</th>
            {columns.map((n) => (
              <th scope="col" key={n} aria-label={'Column ' + n}>
                C{n}
              </th>
            ))}
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {field.rows.map((row, i) => {
            const crop = row.crop ?? row.progress?.seed
            const status = rowStatus(field, row, farm)
            const active = task?.worked?.includes(i) || moving === i
            const highlighted = marked.includes(i + 1)
            return (
              <tr
                key={i}
                className={active ? 'moving' : undefined}
                data-highlighted={highlighted || undefined}
              >
                <th
                  scope="row"
                  aria-label={'Row ' + (i + 1) + (highlighted ? ', highlighted' : '')}
                >
                  R{i + 1}
                </th>
                {mapSections(row, farm.day, field.irrigation).map(({ state, worked }, col) => (
                  <td
                    key={col}
                    data-stage={state}
                    title={`Row ${i + 1} · Col ${col + 1} · ${state}`}
                  >
                    <span className="sr-only">
                      {state}
                      {worked && ', worked'}
                    </span>
                    {worked && <Check size={14} aria-hidden="true" />}
                  </td>
                ))}
                <td>
                  {crop && (
                    <span>
                      <img src={'/menu/' + crop + '.svg'} alt="" />
                      {cropInfo[crop].name}
                    </span>
                  )}
                  {row.progress
                    ? row.progress.sections.length + '/' + SECTIONS + ' sections'
                    : status.dry
                      ? status.text
                      : row.state}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
