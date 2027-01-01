import { useState } from 'react'
import { harvesterFor, harvesterNames, harvesterPrices } from './harvesters'
import { ArrowRight, CloudRain, LockKeyhole, Sprout, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CropIcon, type BusinessProps } from './Business'
import { eventIcons } from './Events.tsx'
import { eventNames, upcomingEvents } from './events'
import { calendar, cropInfo, crops, seasonDays, type Crop } from './crops'
import { cashChange, hasWide, money, type Farm } from './farm'
import {
  affordableRows,
  fertilizerCost,
  headerNames,
  plantingBlock,
  cropPlan,
  rainMoisture,
  seedFloor,
  waterUse,
} from './growing'
import type { Language } from './language'
import { member } from './pythonValues'
import { discount, demand, saleValue } from './market'
import { careScript, plantingScript, scriptFor } from './scripts'
import './planning.css'

export function WeatherStrip({ farm }: { farm: Farm }) {
  const { day, seed } = farm
  const events = upcomingEvents(farm)
  const today = calendar(day, seed)
  return (
    <section aria-label="Weather forecast" className="forecast">
      <div className="lineTitle">
        <b>
          {today.season} · {today.seasonDay}/{seasonDays} · Year {today.year}
        </b>
        <small>
          {today.rain ? `Rain tonight · +${rainMoisture(farm)} moisture` : 'Dry tonight'}
        </small>
      </div>
      <div className="outlook">
        {Array.from({ length: 7 }, (_, i) => {
          const { season, rain } = calendar(day + i, seed)
          const event = events.find((e) => e.day === day + i)
          const EventIcon = event && eventIcons[event.kind]
          const label =
            'Day ' +
            (day + i) +
            ' · ' +
            season +
            (rain ? ' · rain' : ' · dry') +
            (event ? ' · ' + eventNames[event.kind].toLowerCase() : '')
          return (
            <span key={i} aria-label={label} title={label} data-rain={rain}>
              {i ? day + i : 'Today'}
              {rain ? <CloudRain /> : <Sun />}
              {rain ? 'Rain' : 'Dry'}
              {EventIcon && <EventIcon className="eventIcon" data-kind={event.kind} />}
            </span>
          )
        })}
      </div>
    </section>
  )
}

export function CropBook({
  farm,
  field,
  open,
  busy,
  language,
  initialCrop,
  load,
}: BusinessProps & { initialCrop?: Crop; language: Language; load: (code: string) => void }) {
  const [crop, setCrop] = useState<Crop>(
    initialCrop ?? field.rows.find((row) => row.crop)?.crop ?? 'wheat',
  )
  const info = cropInfo[crop]
  const machine = harvesterFor[crop]
  const needsMachine = !farm.ownedHarvesters.includes(machine)
  const locked = farm.served.length < info.unlock
  const paid = field.rows.filter((row) => row.progress?.seed)
  const reason = plantingBlock(farm, field, crop)
  const price = saleValue(farm, crop, 1)
  const best = crops
    .filter((c) => !plantingBlock(farm, field, c))
    .map((c) => ({ id: c, ...cropPlan(farm, field, c) }))
    .filter((p) => p.free.length && p.free.length <= affordableRows(farm, p.id))
    .sort((a, b) => b.margin - a.margin)[0]
  const { free, output, cost, maintenance, net, margin } = cropPlan(farm, field, crop)
  return (
    <>
      <WeatherStrip farm={farm} />
      <div className="lineTitle">
        <h3>{field.name}</h3>
        <button className="link" onClick={() => open('fields')}>
          Soil report <ArrowRight size={14} />
        </button>
      </div>
      {paid.length > 0 && (
        <aside className="seedCard">
          <small>
            Already paid · {paid.map((row) => cropInfo[row.progress!.seed!].name).join(', ')}.
            Finish these rows even after the planting window closes.
          </small>
          <button
            className="smallButton"
            disabled={busy}
            onClick={() => load(scriptFor('tilled', crop, false, language, field.drill, true))}
          >
            Resume paid rows
          </button>
        </aside>
      )}
      {best && (
        <button className="link marginPick" onClick={() => setCrop(best.id)}>
          Top estimate · {cropInfo[best.id].name} · {cashChange(best.margin)}/night{' '}
          <ArrowRight size={14} />
        </button>
      )}
      <div className="varieties" role="group" aria-label="Select a crop">
        {crops.map((id) => {
          const entry = cropInfo[id]
          const locked = farm.served.length < entry.unlock
          return (
            <button
              key={id}
              aria-pressed={crop === id}
              onClick={() => setCrop(id)}
              title={entry.name + ' · ' + (plantingBlock(farm, field, id) || 'In season')}
            >
              <CropIcon crop={id} />
              {entry.name}
              {locked && <LockKeyhole aria-label="Locked" size={11} />}
            </button>
          )
        })}
      </div>
      <section className="seedCard" aria-live="polite">
        <div className="lineTitle">
          <b>
            <CropIcon crop={crop} /> {info.name}
          </b>
          <code>Crop.{member(crop)}</code>
        </div>
        <small>
          {info.group} · {info.seasons.length === 4 ? 'All seasons' : info.seasons.join(' / ')}
          {info.soil && ' · prefers ' + info.soil}
          {' · ' +
            harvesterNames[machine] +
            (needsMachine ? ' · ' + money(harvesterPrices[machine]) : ' (owned)')}
          {info.header && ' · requires ' + headerNames[info.header]}
        </small>
        <dl className="metrics">
          <div>
            <dt>Seed / row</dt>
            <dd>{money(info.seed)}</dd>
          </div>
          <div>
            <dt>Growth</dt>
            <dd>{info.days}d</dd>
          </div>
          <div>
            <dt>Water / night</dt>
            <dd>{waterUse(crop, farm)}%</dd>
          </div>
          <div>
            <dt>Price / crate</dt>
            <dd>{money(price)}</dd>
          </div>
        </dl>
        <small>
          Base yield {info.crates} {info.crates === 1 ? 'crate' : 'crates'} per row.
          {info.group === 'Legumes' && ' Restores 30 fertility at harvest.'}
          {info.shelfLife &&
            ' Pick within ' +
              info.shelfLife +
              ' days of ripening. Stored crates then keep for ' +
              info.shelfLife +
              ' days.'}
          {info.regrow && ' Stays planted and regrows in ' + info.regrow + ' nights.'}
        </small>
        {reason ? (
          <p className="warning">{reason}</p>
        ) : free.length ? (
          <p>
            {free.length} open rows · {money(cost)} seed → {output} crates. Today’s rate covers{' '}
            {demand(farm, crop)} crates after a {discount(farm, crop)}% cut from past sales.{' '}
            {cashChange(net)} after seed and {money(maintenance)} standard upkeep ·{' '}
            {cashChange(margin)}/night.
          </p>
        ) : (
          <p>No open rows. Harvest annual crops or clear perennial rows first.</p>
        )}
        {!reason && free.length > affordableRows(farm, crop) && (
          <small className="warning">
            You can afford {affordableRows(farm, crop)} of {free.length} rows.
            {seedFloor(crop) > 0 && ' Keep $25 for wheat in case you lose this crop.'}
          </small>
        )}
        <div className="actions">
          {!reason && free.length > 0 ? (
            <Button
              className="primary"
              disabled={busy}
              onClick={() => load(plantingScript(crop, hasWide(field), language, field))}
            >
              <Sprout /> Load planting script
            </Button>
          ) : (
            reason && (
              <button
                className="smallButton"
                onClick={() =>
                  locked
                    ? open('contracts')
                    : open(
                        'shop',
                        needsMachine
                          ? machine
                          : info.header && !field[info.header]
                            ? info.header
                            : 'greenhouse',
                      )
                }
              >
                {locked ? 'Contracts' : needsMachine ? 'View harvester' : 'Equipment shop'}{' '}
                <ArrowRight />
              </button>
            )
          )}
          <button className="link" onClick={() => open('stock')}>
            Storage <ArrowRight />
          </button>
        </div>
      </section>
      <h3>Care scripts</h3>
      <small>
        Fertility below 35 costs one crate. At 85 or above, gain one. Matching soil adds one.
        Repeating a crop drains more fertility. Weeds cost one crate. Each pass uses shift time and
        fuel.
      </small>
      <div className="actions">
        <button
          className="smallButton"
          disabled={busy}
          onClick={() => load(careScript('fertilize', language))}
        >
          Fertilize · {money(fertilizerCost)}/row
        </button>
        <button
          className="smallButton"
          disabled={busy}
          onClick={() => load(careScript('weed', language))}
        >
          Remove weeds
        </button>
        {field.rows.some((r) => r.crop && cropInfo[r.crop].regrow) && (
          <button
            className="smallButton"
            disabled={busy}
            onClick={() => load(careScript('clear', language))}
          >
            Clear fruit rows
          </button>
        )}
      </div>
      <small>
        Load a script to inspect and edit it before running. Clearing removes the plants and any
        unpicked fruit.
      </small>
    </>
  )
}
