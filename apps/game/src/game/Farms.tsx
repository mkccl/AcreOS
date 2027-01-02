import { useState } from 'react'
import { ArrowRight, CalendarClock, ChevronRight, Truck } from 'lucide-react'
import { todayNet } from './cashFlow'
import { CropIcon, type BusinessProps } from './Business'
import { cropInfo, crops } from './crops'
import { cashChange, money, type Farm, type Program } from './farm'
import { primaryName } from './machines'
import { buyerGoal } from './market'
import {
  capacity,
  collect,
  depotCapacity,
  estates,
  haul,
  haulCapacity,
  haulLimit,
  room,
  setRoute,
  siteIndex,
  stored,
} from './logistics'

function Ledger({ farm }: { farm: Farm }) {
  const [detail, setDetail] = useState<number>()
  const today = todayNet(farm)
  const days = farm.net.map((value, i) => ({ day: farm.day - farm.net.length + i, value }))
  const sum = (n: number) => farm.net.slice(-n).reduce((a, b) => a + b, 0)
  const scale = Math.max(1, ...farm.net.map(Math.abs))
  const day = days.find((d) => d.day === detail) ?? days.at(-1)
  return (
    <section aria-label="Cash flow">
      <dl className="metrics farmTotals">
        <div>
          <dt>Balance</dt>
          <dd>{money(farm.balance)}</dd>
        </div>
        <div>
          <dt>Today</dt>
          <dd>{cashChange(today)}</dd>
        </div>
        {[7, 28].map((n) => (
          <div key={n}>
            <dt>Last {n} days</dt>
            <dd>{days.length ? cashChange(sum(n)) : '—'}</dd>
          </div>
        ))}
      </dl>
      {day && (
        <>
          <div className="history" role="group" aria-label="Select a completed day">
            {days.map(({ value, day: n }) => (
              <button
                key={n}
                aria-label={'Day ' + n + ' · ' + cashChange(value)}
                aria-pressed={day.day === n}
                onClick={() => setDetail(n)}
                onFocus={() => setDetail(n)}
                title={'Day ' + n + ' · ' + cashChange(value)}
              >
                <span
                  data-loss={value < 0}
                  style={{ height: Math.max(2, (Math.abs(value) / scale) * 46) + '%' }}
                />
              </button>
            ))}
          </div>
          <div className="historyKey">
            <small>Day {days[0].day}</small>
            <output>
              Day {day.day} · {cashChange(day.value)}
            </output>
            <small>Day {farm.day - 1}</small>
          </div>
        </>
      )}
      <small>
        Totals include all income and costs for completed days on record. See Storage for a daily
        breakdown.
      </small>
    </section>
  )
}

type Props = BusinessProps & { programs: Program[]; choose: (id: number) => void }
export function Farms(props: Props) {
  const { farm, field, busy, trade, open, choose, programs } = props
  const tractorCount = farm.fields.length + (farm.extraTractors?.length ?? 0)
  function fields(site: number) {
    return (
      <div className="fleetFields">
        {farm.fields
          .filter((f) => siteIndex(f.id) === site)
          .map((f) => {
            const driver = programs.find((p) => p.fields.includes(f.id))
            return (
              <button key={f.id} onClick={() => choose(f.id)} aria-pressed={field.id === f.id}>
                <span>
                  {f.name} <ChevronRight size={14} />
                </span>
                <small>
                  {primaryName(farm, f)} · {driver?.name || 'Manual'}
                </small>
              </button>
            )
          })}
      </div>
    )
  }
  return (
    <>
      <div className="ledger">
        <span>
          {farm.depots.length + 1} / {estates.length + 1} farms · {tractorCount}{' '}
          {tractorCount === 1 ? 'tractor' : 'tractors'}
        </span>
        <button className="link" onClick={() => open('programs')}>
          <CalendarClock /> Schedules
        </button>
      </div>
      <Ledger farm={farm} />
      <div className="lineTitle">
        <h3>Home farm</h3>
        <button className="link" onClick={() => open('stock')}>
          {stored(farm)} / {capacity(farm)} crates <ArrowRight size={14} />
        </button>
      </div>
      {fields(-1)}
      <small>
        Buyers and plants take crops from home storage. Pickups keep each crate’s original expiry
        date.
      </small>
      {estates.map(({ name, price, unlock }, site) => {
        const depot = farm.depots[site]
        if (!depot)
          return (
            <div className="listing" key={site}>
              <div className="listingBody">
                <b>
                  {name} · {money(price)}
                </b>
                <small>Two fields, two tractors and a {depotCapacity}-crate depot.</small>
                <small>
                  {site > farm.depots.length
                    ? 'Buy ' + estates[site - 1].name + ' first'
                    : farm.served.length < unlock
                      ? buyerGoal(unlock) + ' to unlock'
                      : farm.fields.length < 3
                        ? 'Buy all three home fields first'
                        : 'Available in the shop'}
                </small>
              </div>
              <button className="smallButton" onClick={() => open('shop')}>
                Shop <ArrowRight />
              </button>
            </div>
          )
        const free = room(farm, 0)
        const left = haulCapacity - depot.hauled
        const count = stored(depot)
        const pickup = Math.min(free, left, count)
        return (
          <section key={site} className="seedCard depot" aria-label={name}>
            <div className="lineTitle">
              <b>{name}</b>
              <small>
                {count} / {depotCapacity} crates
              </small>
            </div>
            {fields(site)}
            <div className="lineTitle">
              <small>
                {left} / {haulCapacity} daily pickup slots left
              </small>
              <label>
                <input
                  type="checkbox"
                  checked={depot.auto}
                  disabled={busy}
                  aria-label={name + ' automatic pickup'}
                  onChange={() =>
                    trade(
                      (f) => setRoute(f, site, !depot.auto),
                      name + (depot.auto ? ' · Manual pickup' : ' · Automatic pickup at dawn'),
                    )
                  }
                />
                Auto pickup
              </label>
            </div>
            {crops
              .filter((c) => depot.stock[c])
              .map((c) => {
                const limit = haulLimit(farm, site, c)
                const expires = depot.lots.find((l) => l.crop === c)?.expires
                return (
                  <div className="listing" key={c}>
                    <CropIcon crop={c} />
                    <div className="listingBody">
                      <b>
                        {depot.stock[c]} {cropInfo[c].name}
                      </b>
                      {expires && <small className="warning">First expiry · Day {expires}</small>}
                    </div>
                    <button
                      className="smallButton"
                      disabled={busy || !limit}
                      aria-label={'Haul ' + limit + ' ' + cropInfo[c].name + ' from ' + name}
                      onClick={() =>
                        trade(
                          (f) => haul(f, site, c, limit),
                          name + ' → Home · ' + limit + ' ' + cropInfo[c].name,
                        )
                      }
                    >
                      Haul {limit}
                    </button>
                  </div>
                )
              })}
            {count > 0 && (
              <div className="actions">
                <button
                  className="smallButton"
                  disabled={busy || !pickup}
                  onClick={() =>
                    trade((f) => collect(f, site), name + ' → Home · ' + pickup + ' crates')
                  }
                >
                  <Truck /> Collect {pickup} from {name}
                </button>
                {!free ? (
                  <button className="link" onClick={() => open('stock')}>
                    Free home storage <ArrowRight />
                  </button>
                ) : (
                  !left && <small>More pickups tomorrow.</small>
                )}
              </div>
            )}
          </section>
        )
      })}
      {farm.depots.length > 0 && (
        <p>
          Each depot has its own pickup limit. Automatic routes run after spoilage and before
          scripts at dawn. The earliest expiring crates go first.
        </p>
      )}
      <div className="actions">
        <button className="smallButton" onClick={() => open('fields')}>
          Fields &amp; tractors
        </button>
        <button className="link" onClick={() => open('contracts')}>
          Supply contracts <ArrowRight />
        </button>
      </div>
    </>
  )
}
