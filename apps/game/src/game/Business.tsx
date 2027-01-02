import type { ShopItem } from './shopScenes'
import type { Language } from './language'
import { useState } from 'react'
import { ArrowRight, Check, CircleAlert, RefreshCw, Truck, Warehouse } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  clockTime,
  forecast,
  money,
  names,
  passMinutes,
  tractors,
  TANK_LITRES,
  type Farm,
  type Field,
  type Program,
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
  discount,
  demand,
  saleValue,
  surplusPercent,
  buyerGoal,
  dueDay,
  inventory,
  offersFor,
  stored,
  unavailable,
  type Crop,
  type Offer,
} from './market'
import { allocation, priceOutlook, storageSale } from './storage'
import './storage.css'
import { FieldMap } from './FieldMap'
import { RushOrder } from './Events.tsx'
import { BuyerPath } from './BuyerPath'
import { CashFlow } from './CashFlowPanel'
import { itemInfo, items, products, productInfo, processing, type Item } from './industry'
import { siteName } from './logistics'
import { primaryName } from './machines'
import { guidance } from './dayLesson'
import { SolutionLink, TaskHint, type TaskActions } from './OwnCodeTask'
import { calendar } from './crops'
import { plantingBlock, rainCovers, rainMoisture, rowNeedsWater } from './growing'

export type Department =
  'fleet' | 'farms' | 'production' | 'crops' | 'contracts' | 'stock' | 'shop' | 'fields'
export type Trade = (change: (farm: Farm) => Farm, message: string) => void
export type BusinessProps = {
  farm: Farm
  field: Field
  busy: boolean
  trade: Trade
  open: (tab: Department | 'programs' | 'silo', item?: ShopItem) => void
}

export function CropIcon({ crop }: { crop: Item }) {
  return <img className="cropIcon" src={'/menu/' + crop + '.svg'} alt="" />
}

export function Cargo({ offer }: { offer: Offer }) {
  return (
    <span className="cargo">
      {items.map(
        (c) =>
          offer.needs[c] && (
            <span key={c}>
              <CropIcon crop={c} />
              {offer.needs[c]} {itemInfo[c].name.toLowerCase()}
            </span>
          ),
      )}
    </span>
  )
}

function HarvestPlan({ farm, crop }: { farm: Farm; crop: Crop }) {
  const { needed, packed, ripe, growing, late, shortage, sowBy } = forecast(farm, crop)
  const remaining = needed - packed
  const atDepots = farm.depots.reduce((n, d) => n + d.stock[crop], 0)
  const due = farm.contract?.due ?? farm.day
  const dryTonight = farm.fields.reduce(
    (sum, field) =>
      sum +
      field.rows.filter(
        (row) =>
          row.crop === crop &&
          row.state === 'growing' &&
          row.readyDay <= due &&
          rowNeedsWater(row, farm) &&
          !rainCovers(row, farm),
      ).length,
    0,
  )
  const status = [
    atDepots && atDepots + ' at depots',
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
      {remaining > ripe && dryTonight > 0 && (
        <small className="warning">
          Water {dryTonight} {dryTonight === 1 ? 'row' : 'rows'} today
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

export function Contracts({
  farm,
  field,
  busy,
  trade,
  open,
  onStartSeason,
}: BusinessProps & { onStartSeason?: () => void }) {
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
      <section aria-labelledby="change-order">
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
      <BuyerPath farm={farm} onStartSeason={onStartSeason} />
      <RushOrder farm={farm} busy={busy} trade={trade} />
      {active ? (
        <section className="currentOrder">
          <div className="lineTitle">
            <h3>{active.name}</h3>
            <strong>{money(active.reward)}</strong>
          </div>
          {crops.map((c) => active.needs[c] && <HarvestPlan key={c} farm={farm} crop={c} />)}
          {products.map((p) => {
            const need = active.needs[p]
            if (!need) return null
            const plant = farm.plants[p]
            return (
              <div key={p} className="packing">
                <div className="cargo">
                  <span>
                    <CropIcon crop={p} /> {productInfo[p].name}
                  </span>
                  <span>
                    {Math.min(need, inventory(farm, p))}/{need} ready
                  </span>
                </div>
                {plant && (
                  <small>
                    {plant.incoming} in transit · {plant.inputs} waiting · {processing(plant)}{' '}
                    processing
                  </small>
                )}
                <button className="link" onClick={() => open('production')}>
                  Production <ArrowRight size={14} />
                </button>
              </div>
            )
          })}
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
      {offersFor(farm)
        .filter((o) => o !== active)
        .map((o) => {
          const needed = crops.reduce((n, c) => n + (o.needs[c] ?? 0), 0)
          const reason = unavailable(farm, o)
          const block =
            !reason &&
            crops.find(
              (c) =>
                (o.needs[c] ?? 0) > farm.stock[c] &&
                farm.fields.every((f) => plantingBlock(farm, f, c)),
            )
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
                {block && (
                  <small className="warning">
                    {cropInfo[block].name} · {plantingBlock(farm, field, block)}
                  </small>
                )}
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
}: Pick<BusinessProps, 'farm' | 'busy' | 'trade'> & { crop: Item }) {
  const [quantity, setQuantity] = useState('1')
  const count = Number(quantity)
  const [review, setReview] = useState<Farm>()
  const { total, needed, reserved, surplus } = allocation(farm, crop)
  const { days, best } = priceOutlook(crop, farm.day, farm)
  const price = days[0].price
  const wanted = demand(farm, crop)
  const info = itemInfo[crop]
  const lot = farm.lots.find((l) => l.crop === crop)
  const valid = Number.isSafeInteger(count) && count > 0 && count <= total
  const atRisk = valid && count > surplus
  const reviewing = atRisk && review === farm
  function sellStock(amount: number, confirmed = false) {
    trade(
      (f) => storageSale(f, crop, amount, confirmed && review === f),
      'Sold ' + amount + ' ' + info.name + ' · +' + money(saleValue(farm, crop, amount)),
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
            {'plant' in info ? (
              info.plant + ' · finished goods'
            ) : (
              <>
                {money(info.seed)} seed · {info.days} {info.days === 1 ? 'day' : 'days'} to grow
              </>
            )}
          </small>
          {farm.served.length < info.unlock && <small>{buyerGoal(info.unlock)} to unlock</small>}
          <small className="orderNeed">
            {surplus} surplus
            {needed > 0 && ` · ${reserved}/${needed} reserved for order`}
          </small>
          <small>{wanted ? wanted + ' at today’s rate' : 'Surplus rate · demand met'}</small>
          {lot && (
            <small className="warning">
              {lot.count} expire on day {lot.expires} · oldest sold first
            </small>
          )}
        </div>
        <div className="listingEnd">
          <b>{money(price)}</b>
          <small>per crate</small>
        </div>
      </div>
      <details className="priceOutlook">
        <summary>
          {info.name} · 7 days · Best next crate{' '}
          {best.day === farm.day ? 'today' : 'day ' + best.day} at {money(best.price)}
        </summary>
        <small>
          Price cut from sales · {discount(farm, crop)}% today · {discount(farm, crop, 1)}% tomorrow.
          Forecast assumes no further sales. Each day off restores 12 percentage points.
        </small>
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
          Sell {surplus} surplus {info.name.toLowerCase()} · {money(saleValue(farm, crop, surplus))}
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
            {wanted > 0 && wanted < total && (
              <button
                className="quiet"
                onClick={() => {
                  setReview(undefined)
                  setQuantity(String(wanted))
                }}
              >
                Full price
              </button>
            )}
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
                {valid && ' · ' + money(saleValue(farm, crop, count))}
              </button>
            )}
          </div>
          {!valid && <small className="warning">Choose a whole number from 1 to {total}.</small>}
          {valid && count > wanted && (
            <small className="warning">{count - wanted} at the reduced surplus price.</small>
          )}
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
              Confirm sale of {count} {info.name.toLowerCase()} ·{' '}
              {money(saleValue(farm, crop, count))}
            </button>
          )}
        </>
      )}
    </section>
  )
}

export function Storage(props: BusinessProps) {
  const { farm, open } = props
  const [all, setAll] = useState(false)
  const visible = items.filter((c) => all || inventory(farm, c) || activeOffer(farm)?.needs[c])
  return (
    <>
      <div className="ledger">
        <span>
          {stored(farm)} / {capacity(farm)} crates
        </span>
        <span>{money(farm.balance)}</span>
      </div>
      <CashFlow farm={farm} />
      <div className="actions">
        <button className="link" onClick={() => open('farms')}>
          Farms &amp; logistics <ArrowRight />
        </button>
        <small>
          {farm.depots.length
            ? farm.depots.reduce((n, d) => n + stored(d), 0) + ' crates at depots · '
            : ''}
          View 28-day cash flow
        </small>
      </div>
      <p>
        Daily quotas reset each morning. Extra crates earn {surplusPercent(farm)}%. Each sale cuts
        tomorrow’s price by 5 percentage points per raw crate or 10 per finished product, up to 60%.
        Contracts stay fixed.
      </p>
      <div className="actions">
        <button className="smallButton" onClick={() => setAll(!all)}>
          {all ? 'Show inventory' : 'All market prices'}
        </button>
        <button className="link" onClick={() => open('crops')}>
          Crop planner <ArrowRight />
        </button>
      </div>
      <div className="actions">
        <button className="link" onClick={() => open('production')}>
          Production <ArrowRight />
        </button>
        <small>Finished goods stay at the plant and use no raw storage.</small>
      </div>
      {!visible.length && <p>No crops in storage. Harvest ripe rows to fill it.</p>}
      {farm.spoiled > 0 && <small>{farm.spoiled} crates spoiled in the field or store.</small>}
      {visible.map((c) => (
        <StockLine key={c} crop={c} {...props} />
      ))}
      <div className="actions">
        <button className="smallButton" onClick={() => open('contracts')}>
          <Truck /> {canDeliver(farm) ? 'Order ready' : 'Contracts'}
        </button>
        {!farm.silo && (
          <button className="link" onClick={() => open('silo')}>
            Buy a silo <ArrowRight />
          </button>
        )}
      </div>
    </>
  )
}
type FleetProps = BusinessProps & {
  trip?: string
  paused: boolean
  language: Language
  programs: Program[]
  choose: (id: number) => void
  load: (script: string) => void
  teach?: boolean
  advance?: () => void
  own?: TaskActions
}
export function Fields({
  farm,
  field,
  language,
  programs,
  choose,
  open,
  busy,
  paused,
  trip,
  load,
  teach,
  advance,
  own,
}: FleetProps) {
  const goal = guidance(farm, field.id, language, teach)
  return (
    <div className="fleetLayout">
      <section aria-label="Fleet">
        <div className="ledger">
          <span>
            Day {farm.day} · {farm.harvests} {farm.harvests === 1 ? 'row' : 'rows'} harvested
          </span>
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
                  {f.name} · {primaryName(farm, f)}
                </b>
                <small>
                  {siteName(f.id)} · {f.rows.length} rows ·{' '}
                  {program ? 'Daily · ' + program.name : 'Manual'}
                </small>
              </span>
              <span className="listingEnd">
                {clockTime(f.minutes)}
                {field.id === f.id && <Check />}
              </span>
            </button>
          )
        })}
        <div className="actions">
          <button className="link" onClick={() => open('crops')}>
            Crop planner <ArrowRight />
          </button>
          <small>
            {calendar(farm.day, farm.seed).rain
              ? `Rain tonight · +${rainMoisture(farm)} moisture`
              : 'Dry tonight'}
          </small>
        </div>
        <div className="actions">
          <button className="link" onClick={() => open('farms')}>
            Farms &amp; logistics <ArrowRight />
          </button>
          <small>Manage pickups and check cash flow</small>
        </div>
      </section>
      <section aria-label="Selected field">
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
        <FieldMap trip={trip} key={field.id} farm={farm} field={field} busy={busy} paused={paused} />
        {own ? (
          <div className="fieldTask">
            <h3>{own.task.title}</h3>
            <p>{own.task.goal}</p>
            <p className="taskHint">
              <TaskHint text={own.task.hint} />
            </p>
          </div>
        ) : (
          <p>{goal.description}</p>
        )}
        <div className="actions">
          {own ? (
            <>
              <button className="smallButton" disabled={busy} onClick={own.write}>
                Write the script
              </button>
              <SolutionLink solve={own.solve} disabled={busy} />
            </>
          ) : goal.target !== undefined ? (
            <button className="smallButton" onClick={() => choose(goal.target!)}>
              {goal.title}
            </button>
          ) : goal.lesson === 'nextDay' ? (
            <button className="smallButton" disabled={busy} onClick={advance}>
              Next day
            </button>
          ) : goal.action ? (
            <button
              className="smallButton"
              onClick={() => open(goal.action === 'deliver' ? 'contracts' : goal.action!)}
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
      </section>
    </div>
  )
}
