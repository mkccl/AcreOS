import type { Language } from './language'
import { useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronRight,
  CircleAlert,
  Droplets,
  Gauge,
  House,
  LandPlot,
  MoveHorizontal,
  RadioTower,
  RefreshCw,
  Tractor,
  Truck,
  Warehouse,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  clockTime,
  equipTractor,
  forecast,
  money,
  names,
  needsWater,
  passMinutes,
  purchase,
  quote,
  seedReserve,
  tractorName,
  tractorModels,
  tractorQuote,
  tractors,
  TANK_LITRES,
  SECTIONS,
  REFILL_MINUTES,
  type Farm,
  type Field,
  type Program,
  type Purchase,
} from './farm'
import {
  accept,
  activeOffer,
  canDeliver,
  cancel,
  capacity,
  cropInfo,
  crops,
  deliver,
  buyerGoal,
  dueDay,
  offers,
  stored,
  unavailable,
  type Crop,
  type Offer,
} from './market'
import { allocation, priceOutlook, storageSale } from './storage'
import './storage.css'
import { mission } from './scripts'

export type Department = 'contracts' | 'stock' | 'shop' | 'fields'
export type Trade = (change: (farm: Farm) => Farm, message: string) => void
type BusinessProps = {
  farm: Farm
  field: Field
  busy: boolean
  trade: Trade
  open: (tab: Department | 'programs') => void
}

export function CropIcon({ crop }: { crop: Crop }) {
  return <img className="cropIcon" src={'/menu/' + crop + '.svg'} alt="" />
}

export function Cargo({ offer }: { offer: Offer }) {
  return (
    <span className="cargo">
      {crops.map(
        (c) =>
          offer.needs[c] && (
            <span key={c}>
              <CropIcon crop={c} />
              {offer.needs[c]} {cropInfo[c].name.toLowerCase()}
            </span>
          ),
      )}
    </span>
  )
}

function HarvestPlan({ farm, crop }: { farm: Farm; crop: Crop }) {
  const { needed, packed, ripe, growing, dry, late, shortage, sowBy } = forecast(farm, crop)
  const remaining = needed - packed
  const status = [
    ripe && ripe + ' ready to harvest',
    growing && growing + ' growing',
    late && late + ' ripening after pickup',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="packing">
      <div className="cargo">
        <span>
          <CropIcon crop={crop} />
          {cropInfo[crop].name}
        </span>
        <span>
          {packed}/{needed} stored
        </span>
      </div>
      {remaining > 0 && status && <small>{status}</small>}
      {remaining > ripe && dry > 0 && (
        <small className="warning">
          Water {dry} {dry === 1 ? 'row' : 'rows'} today
        </small>
      )}
      {shortage > 0 && (
        <small className={sowBy <= farm.day ? 'warning' : undefined}>
          {shortage} more {shortage === 1 ? 'crate' : 'crates'} needed ·{' '}
          {sowBy < farm.day
            ? 'New seeds won’t ripen in time'
            : sowBy === farm.day
              ? 'Plant today'
              : 'Plant by day ' + sowBy}
        </small>
      )}
    </div>
  )
}

export function Contracts({ farm, busy, trade, open }: BusinessProps) {
  const active = activeOffer(farm)
  const [confirm, setConfirm] = useState<Offer | 'cancel'>()
  const due = farm.contract?.due ?? 0
  const ready = canDeliver(farm)
  const start = active && farm.availableFrom[active.id]
  const choose = (offer: Offer) => {
    trade(
      (f) => accept(f.contract ? cancel(f) : f, offer.id),
      offer.name + ' accepted · due day ' + dueDay(farm.day, offer),
    )
    setConfirm(undefined)
  }
  if (confirm && active) {
    return (
      <section role="alertdialog" aria-labelledby="change-order">
        <h3 id="change-order">Cancel the {active.name} order?</h3>
        <p>
          All crops stay in storage. The buyer will be unavailable until day{' '}
          {Math.max(farm.day + 1, farm.availableFrom[active.id] ?? 0)}.
        </p>
        {confirm !== 'cancel' && (
          <p>
            You’ll take the {confirm.name} order for {money(confirm.reward)}.
          </p>
        )}
        <div className="actions">
          <button className="smallButton" onClick={() => setConfirm(undefined)}>
            Keep order
          </button>
          <button
            className="smallButton danger"
            disabled={busy}
            onClick={() => {
              if (confirm === 'cancel') {
                trade(cancel, active.name + ' order cancelled. Stock kept.')
                setConfirm(undefined)
              } else choose(confirm)
            }}
          >
            {confirm === 'cancel' ? 'Cancel order' : 'Switch order'}
          </button>
        </div>
      </section>
    )
  }
  return (
    <>
      <div className="ledger">
        <span>
          Day {farm.day} · {farm.served.length}/{offers.length} buyers supplied
        </span>
        <span>
          {farm.deliveries} delivered · {farm.missed} missed
        </span>
      </div>
      {active ? (
        <section className="currentOrder">
          <div className="lineTitle">
            <h3>{active.name}</h3>
            <strong>{money(active.reward)}</strong>
          </div>
          {crops.map((c) => active.needs[c] && <HarvestPlan key={c} farm={farm} crop={c} />)}
          <div className="orderDate">
            {start && start > farm.day ? 'Next pickup opens day ' + start + ' · ' : ''}
            {due === farm.day ? 'Due today' : 'Due day ' + due}
            {active.recurring && ' · every ' + active.days + ' days'}
          </div>
          <div className="actions">
            {ready ? (
              <Button
                className="primary"
                disabled={busy}
                onClick={() =>
                  trade(deliver, active.name + ' delivered · +' + money(active.reward))
                }
              >
                <Truck /> Deliver for {money(active.reward)}
              </Button>
            ) : (
              <button className="smallButton" onClick={() => open('stock')}>
                <Warehouse /> View storage
              </button>
            )}
            <button className="quiet" disabled={busy} onClick={() => setConfirm('cancel')}>
              Cancel order
            </button>
          </div>
        </section>
      ) : (
        <p>
          Pick one order. Harvest into storage, then deliver by the end of the last day to get paid.
        </p>
      )}
      <h3>{active ? 'Other orders' : 'Available orders'}</h3>
      {offers
        .filter((o) => o !== active)
        .map((o) => {
          const needed = crops.reduce((n, c) => n + (o.needs[c] ?? 0), 0)
          const reason = unavailable(farm, o)
          return (
            <div className="listing" key={o.id}>
              <div className="listingBody">
                <b>
                  {o.name}{' '}
                  {farm.served.includes(o.id) && (
                    <Check className="buyerCheck" aria-label="Supplied" />
                  )}
                </b>
                <Cargo offer={o} />
                <small>
                  {o.recurring ? (
                    <>
                      <RefreshCw /> Every {o.days} days
                    </>
                  ) : (
                    o.days + ' days'
                  )}
                  {reason && ' · ' + reason}
                </small>
                {!reason && needed > capacity(farm) && (
                  <small className="warning">Needs a silo before delivery</small>
                )}
                {!reason && o.recurring && (
                  <small>
                    First pickup by day {dueDay(farm.day, o)}.{' '}
                    {farm.stock.corn < (o.needs.corn ?? 0) && 'Start corn today.'}
                  </small>
                )}
              </div>
              <div className="listingEnd">
                <b>{money(o.reward)}</b>
                {!reason && (
                  <button
                    className="smallButton"
                    disabled={busy}
                    aria-label={(active ? 'Switch to ' : 'Accept ') + o.name}
                    onClick={() => (active ? setConfirm(o) : choose(o))}
                  >
                    {active ? 'Switch' : 'Accept'}
                  </button>
                )}
              </div>
            </div>
          )
        })}
    </>
  )
}

function StockLine({
  crop,
  farm,
  busy,
  trade,
}: Pick<BusinessProps, 'farm' | 'busy' | 'trade'> & { crop: Crop }) {
  const [quantity, setQuantity] = useState('1')
  const count = Number(quantity)
  const [review, setReview] = useState<Farm>()
  const { total, needed, reserved, surplus } = allocation(farm, crop)
  const { days, best } = priceOutlook(crop, farm.day)
  const price = days[0].price
  const info = cropInfo[crop]
  const valid = Number.isSafeInteger(count) && count > 0 && count <= total
  const atRisk = valid && count > surplus
  const reviewing = atRisk && review === farm
  function sellStock(amount: number, confirmed = false) {
    trade(
      (f) => storageSale(f, crop, amount, confirmed && review === f),
      'Sold ' + amount + ' ' + info.name + ' · +' + money(price * amount),
    )
    setReview(undefined)
    setQuantity('1')
  }
  return (
    <section className="stockLine">
      <div className="listing">
        <CropIcon crop={crop} />
        <div className="listingBody">
          <b>
            {info.name} · {total} {total === 1 ? 'crate' : 'crates'}
          </b>
          <small>
            {money(info.seed)} seed · {info.days} {info.days === 1 ? 'day' : 'days'} to grow
          </small>
          {farm.served.length < info.unlock && <small>{buyerGoal(info.unlock)} to unlock</small>}
          <small className="orderNeed">
            {surplus} surplus
            {needed > 0 && ` · ${reserved}/${needed} reserved for order`}
          </small>
        </div>
        <div className="listingEnd">
          <b>{money(price)}</b>
          <small>per crate</small>
        </div>
      </div>
      <details className="priceOutlook">
        <summary>
          {info.name} · 7 days · Best {best.day === farm.day ? 'today' : 'day ' + best.day} at{' '}
          {money(best.price)}
        </summary>
        <ol>
          {days.map(({ day, price }) => (
            <li key={day} data-best={day === best.day}>
              {day === farm.day ? 'Today' : 'D' + day}
              <b>{money(price)}</b>
            </li>
          ))}
        </ol>
      </details>
      {surplus > 0 && (
        <button
          className="smallButton surplusSale"
          disabled={busy}
          onClick={() => sellStock(surplus)}
        >
          Sell {surplus} surplus {info.name.toLowerCase()} · {money(surplus * price)}
        </button>
      )}
      {total > 0 && (
        <>
          <div className="actions">
            <input
              aria-label={info.name + ' quantity'}
              className="quantity"
              type="number"
              min={1}
              max={total}
              value={quantity}
              onChange={(e) => {
                setReview(undefined)
                setQuantity(e.target.value)
              }}
            />
            <button
              className="quiet"
              onClick={() => {
                setReview(undefined)
                setQuantity(String(total))
              }}
            >
              All
            </button>
            {reviewing ? (
              <button className="quiet" onClick={() => setReview(undefined)}>
                Cancel
              </button>
            ) : (
              <button
                className="smallButton"
                disabled={busy || !valid}
                onClick={() => (atRisk ? setReview(farm) : sellStock(count))}
              >
                Sell {info.name.toLowerCase()}
                {valid && ' · ' + money(count * price)}
              </button>
            )}
          </div>
          {!valid && <small className="warning">Choose a whole number from 1 to {total}.</small>}
          {atRisk && (
            <small className="warning" role="status">
              <CircleAlert /> This sale uses {count - surplus} reserved. Your order will be short{' '}
              {needed - total + count} {info.name.toLowerCase()}.
            </small>
          )}
          {reviewing && (
            <button
              className="smallButton surplusSale"
              disabled={busy}
              onClick={() => sellStock(count, true)}
            >
              Confirm sale of {count} {info.name.toLowerCase()} · {money(count * price)}
            </button>
          )}
        </>
      )}
    </section>
  )
}

export function Storage(props: BusinessProps) {
  const { farm, open } = props
  return (
    <>
      <div className="ledger">
        <span>
          {stored(farm)} / {capacity(farm)} crates
        </span>
        <span>{money(farm.balance)}</span>
      </div>
      <p>Contracts pay a premium. Sell spare crates here at prices that change each morning.</p>
      {crops.map((c) => (
        <StockLine key={c} crop={c} {...props} />
      ))}
      <div className="actions">
        <button className="smallButton" onClick={() => open('contracts')}>
          <Truck /> {canDeliver(farm) ? 'Order ready' : 'Contracts'}
        </button>
        {!farm.silo && (
          <button className="link" onClick={() => open('shop')}>
            Buy a silo <ArrowRight />
          </button>
        )}
      </div>
    </>
  )
}
const icons = {
  expand: LandPlot,
  field: Tractor,
  sensor: RadioTower,
  irrigation: Droplets,
  greenhouse: House,
  turbo: Gauge,
  wide: MoveHorizontal,
  silo: Warehouse,
}
function TractorShop({ farm, field, busy, trade }: BusinessProps) {
  return (
    <>
      <h3>Tractors · {field.name}</h3>
      <small>Buy once for all fields. Switch models freely and keep your upgrades.</small>
      <div className="tractorShop">
        {tractorModels.map((model) => {
          const { code, role, hp, preview, attach, travel, wide, fuel, pass } = tractors[model]
          const { price, owned, reason } = tractorQuote(farm, model)
          const active = model === field.tractor
          const action = owned ? 'Equip' : 'Buy & equip'
          return (
            <section key={model} className="tractorCard" data-active={active}>
              <img src={preview} alt="" />
              <div>
                <b>
                  {code} · {role}
                </b>
                <small>
                  {hp} HP · {fuel} L/pass
                </small>
                <small>
                  {field.turbo ? (
                    <>
                      <s>{pass}</s> {passMinutes({ ...field, tractor: model })}
                    </>
                  ) : (
                    pass
                  )}{' '}
                  min/pass
                </small>
                <small>
                  {travel} min/trip · {attach} min/hitch
                </small>
                <small>{wide ? 'Wide compatible' : 'Single rows only'}</small>
              </div>
              <div className="tractorAction">
                <strong>{owned ? (model === 'a84' ? 'Starter' : 'Owned') : money(price)}</strong>
                {active ? (
                  <span className="owned">
                    <Check /> Equipped
                  </span>
                ) : (
                  <button
                    className="smallButton"
                    disabled={busy || !!reason}
                    aria-label={
                      action +
                      ' ' +
                      code +
                      ' on ' +
                      field.name +
                      (owned ? '' : ' for ' + money(price))
                    }
                    onClick={() =>
                      trade(
                        (f) => equipTractor(f, field.id, model),
                        code + ' equipped on ' + field.name + (owned ? '' : ' · −' + money(price)),
                      )
                    }
                  >
                    {action}
                  </button>
                )}
              </div>
              {reason && <small className="warning">{reason}</small>}
            </section>
          )
        })}
      </div>
      <small>
        {field.turbo && 'Engine upgrade applied. '}
        Each field starts with {TANK_LITRES} L at 06:00. An automatic refill takes {REFILL_MINUTES}{' '}
        min. Wide implements are sold separately.
      </small>
    </>
  )
}
export function Shop(props: BusinessProps) {
  const { farm, field, busy, trade, open } = props
  function listing(item: Purchase) {
    const { name, price, reason, owned, detail } = quote(farm, field, item)
    const Icon = icons[item]
    return (
      <div className="listing" key={item}>
        <Icon />
        <div className="listingBody">
          <b>{name}</b>
          <small>{detail}</small>
          {!owned && reason && <small className="warning">{reason}</small>}
        </div>
        {owned ? (
          <span className="owned">
            <Check />
            {item === 'expand' ? 'Max' : 'Owned'}
          </span>
        ) : (
          <button
            className="smallButton"
            disabled={busy || !!reason}
            aria-label={'Buy ' + name + ' for ' + money(price)}
            onClick={() =>
              trade((f) => purchase(f, field.id, item), name + ' purchased · −' + money(price))
            }
          >
            {!reason && 'Buy '}
            {money(price)}
          </button>
        )}
      </div>
    )
  }
  return (
    <>
      <div className="ledger">
        <button onClick={() => open('fields')}>
          {field.name} <ChevronRight />
        </button>
        <span>
          {money(farm.balance)} · {money(seedReserve(farm))} for seed
        </span>
      </div>
      <TractorShop {...props} />
      <h3>Across the farm</h3>
      {listing('field')}
      {listing('silo')}
      <h3>
        {field.name} · {tractorName(field)}
      </h3>
      {listing('expand')}
      {listing('turbo')}
      {listing('wide')}
      {listing('sensor')}
      {listing('irrigation')}
      {listing('greenhouse')}
      <p>Every purchase leaves enough cash to plant wheat on all your land.</p>
    </>
  )
}

type FleetProps = BusinessProps & {
  language: Language
  programs: Program[]
  choose: (id: number) => void
  load: (script: string) => void
}
export function Fields({ farm, field, language, programs, choose, open, busy, load }: FleetProps) {
  const goal = mission(farm, field.id, language)
  return (
    <>
      <div className="ledger">
        <span>
          Day {farm.day} · {farm.harvests} rows harvested
        </span>
        <span>{money(farm.balance)}</span>
      </div>
      {farm.fields.map((f) => {
        const program = programs.find((p) => p.fields.includes(f.id))
        return (
          <button
            key={f.id}
            className="listing fleetItem"
            onClick={() => choose(f.id)}
            aria-pressed={field.id === f.id}
          >
            <img className="fleetPreview" src={tractors[f.tractor].preview} alt="" />
            <span className="listingBody">
              <b>
                {f.name} · {tractorName(f)}
              </b>
              <small>
                {f.rows.length} rows · {program ? 'Daily · ' + program.name : 'Manual'}
              </small>
            </span>
            <span className="listingEnd">
              {clockTime(f.minutes)}
              {field.id === f.id && <Check />}
            </span>
          </button>
        )
      })}
      <div className="lineTitle">
        <h3>{field.name}</h3>
        <small>
          {names[field.tool]} · {passMinutes(field)} min/pass
        </small>
      </div>
      <small>
        {field.fuel}/{TANK_LITRES} L · {tractors[field.tractor].fuel} L/pass ·{' '}
        {tractors[field.tractor].travel} min/trip · {tractors[field.tractor].attach} min/hitch
      </small>
      <div className="rowList">
        {field.rows.map((row, i) => (
          <span key={i} data-stage={row.state}>
            <b>
              {i + 1} · {row.crop ? cropInfo[row.crop].name : row.state}
            </b>
            {row.progress
              ? row.progress.sections.length + '/' + SECTIONS + ' sections'
              : row.state === 'growing'
                ? needsWater(row)
                  ? 'Water now'
                  : 'Ripe day ' + row.readyDay
                : row.state === 'ripe'
                  ? 'Ready'
                  : row.state === 'soil'
                    ? 'Cultivate'
                    : 'Plant'}
            {field.sensor && row.crop && ' · ' + row.moisture + '%'}
          </span>
        ))}
      </div>
      <p>{goal.description}</p>
      <div className="actions">
        {goal.target !== undefined ? (
          <button className="smallButton" onClick={() => choose(goal.target!)}>
            {goal.title}
          </button>
        ) : goal.action ? (
          <button
            className="smallButton"
            onClick={() => open(goal.action === 'stock' ? 'stock' : 'contracts')}
          >
            {goal.title}
          </button>
        ) : (
          <button className="smallButton" disabled={busy} onClick={() => load(goal.code)}>
            Load · {goal.title}
          </button>
        )}
        <button className="link" onClick={() => open('shop')}>
          Shop <ArrowRight />
        </button>
        <button className="link" onClick={() => open('programs')}>
          Schedule <ArrowRight />
        </button>
      </div>
    </>
  )
}
