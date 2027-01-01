import { useState } from 'react'
import { ArrowRight, Check, Code2, Factory, LockKeyhole, Truck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CropIcon, type BusinessProps } from './Business'
import { cropInfo, type Crop } from './crops'
import { money, outstanding, type Farm } from './farm'
import {
  batchSize,
  dailyLimit,
  freightFee,
  plantCapacity,
  processing,
  productInfo,
  products,
  space,
  truckLeft,
  truckLimit,
  type Product,
} from './industry'
import type { Language } from './language'
import { activeOffer, canDeliver, demand, saleValue, surplusPercent } from './market'
import { build, buildBlock, processBatches, processLimit, shipLimit } from './production'
import { allocation, storageSale, storageShipment } from './storage'
import { productionScript } from './productionScript'
import { member } from './pythonValues'

type Props = BusinessProps & {
  grow: (crop: Crop) => void
  language: Language
  load: (code: string) => void
}

export function Production(props: Props) {
  const { farm } = props
  const [selected, select] = useState<Product>(
    () =>
      products.find((p) => outstanding(farm, p)) ?? products.find((p) => farm.plants[p]) ?? 'flour',
  )
  return (
    <>
      <div className="ledger">
        <span>
          Day {farm.day} · {money(farm.balance)}
        </span>
        <span className="freight">
          <Truck /> {truckLeft(farm.plants)} / {truckLimit} truck slots left
        </span>
      </div>
      <div className="varieties factories" role="group" aria-label="Select a product">
        {products.map((p) => {
          const info = productInfo[p]
          return (
            <button
              key={p}
              aria-pressed={p === selected}
              onClick={() => select(p)}
              title={info.plant}
            >
              <CropIcon crop={p} />
              {info.name}
              {farm.plants[p] ? (
                <Check aria-label="Built" size={12} />
              ) : (
                farm.served.length < info.unlock && <LockKeyhole aria-label="Locked" size={11} />
              )}
            </button>
          )
        })}
      </div>
      <ProductionLine key={selected} {...props} product={selected} />
    </>
  )
}

function ProductionLine({
  product,
  farm,
  open,
  busy,
  trade,
  language,
  load,
  grow,
}: Props & { product: Product }) {
  const recipe = productInfo[product]
  const plant = farm.plants[product]
  const [raw, setRaw] = useState<Crop>(
    () => recipe.crops.find((c) => farm.stock[c] >= batchSize) ?? recipe.crops[0],
  )
  const [quantity, setQuantity] = useState('1')
  const [review, setReview] = useState<{ farm: Farm; action: 'sale' | 'shipment' }>()
  const count = Number(quantity)
  const valid = Number.isSafeInteger(count) && count > 0
  const cost = saleValue(farm, raw, batchSize) + freightFee + recipe.fee
  const price = saleValue(farm, product, 1)
  const blocked = buildBlock(farm, product)
  const offer = activeOffer(farm)
  const ingredients = shipLimit(farm, raw)
  const ready = processLimit(farm, product)
  const needed = offer?.needs[product] ?? 0
  const cropName = cropInfo[raw].name.toLowerCase()
  const name = recipe.name.toLowerCase()
  const { total: sellable, surplus } = allocation(farm, product)
  const rawSurplus = allocation(farm, raw).surplus
  const reservedRaw =
    valid && count <= ingredients ? Math.max(0, count * batchSize - rawSurplus) : 0
  const reservedGoods = valid && count <= sellable ? Math.max(0, count - surplus) : 0
  const reviewing = review?.farm === farm ? review.action : undefined
  function dispatch(action: 'sale' | 'shipment', confirmed = false) {
    if (!confirmed && (action === 'sale' ? reservedGoods : reservedRaw)) {
      setReview({ farm, action })
      return
    }
    const approved = (f: Farm) => confirmed && review?.farm === f && review.action === action
    if (action === 'shipment')
      trade(
        (f) => storageShipment(f, raw, count, approved(f)),
        count * batchSize +
          ' ' +
          cropName +
          ' arriving day ' +
          (farm.day + 1) +
          ' · −' +
          money(count * freightFee),
      )
    else
      trade(
        (f) => storageSale(f, product, count, approved(f)),
        'Sold ' + count + ' ' + name + ' · +' + money(saleValue(farm, product, count)),
      )
    setReview(undefined)
  }
  return (
    <>
      <section className="seedCard">
        <div className="lineTitle">
          <b>
            <CropIcon crop={product} />
            {recipe.plant}
          </b>
          <code>Product.{member(product)}</code>
        </div>
        <div className="ingredients">
          {recipe.crops.map((c) => (
            <button
              key={c}
              className="smallButton"
              aria-pressed={c === raw}
              onClick={() => {
                setReview(undefined)
                setRaw(c)
              }}
            >
              <CropIcon crop={c} />
              {cropInfo[c].name} · {farm.stock[c]}
            </button>
          ))}
        </div>
        <small>
          Each batch takes {batchSize} crates of {cropName}. Freight costs {money(freightFee)}{' '}
          overnight. Processing costs {money(recipe.fee)} and takes {recipe.days}{' '}
          {recipe.days === 1 ? 'night' : 'nights'}.
        </small>
        <p>
          One crate of {name} sells for {money(price)} today.{' '}
          {price >= cost ? money(price - cost) + ' more' : money(cost - price) + ' less'} than
          selling the raw crop after fees.
        </p>
        <small>
          {demand(farm, product)} {name} at today’s rate. Extra crates sell at{' '}
          {surplusPercent(farm)}%.
        </small>
        {!plant && (
          <>
            <div className="actions">
              <Button
                className="primary"
                disabled={busy || !!blocked}
                onClick={() =>
                  trade((f) => build(f, product), recipe.plant + ' built · −' + money(recipe.build))
                }
              >
                <Factory /> Build {recipe.plant.toLowerCase()} · {money(recipe.build)}
              </Button>
              <button className="link" onClick={() => open('contracts')}>
                Contracts <ArrowRight />
              </button>
            </div>
            {blocked && <small className="warning">{blocked}</small>}
          </>
        )}
      </section>
      {plant && (
        <>
          <div className="lineTitle">
            <h3>Batch status</h3>
            <small>
              {space(plant)} / {plantCapacity} slots free
            </small>
          </div>
          <dl className="metrics pipeline">
            <div>
              <dt>On truck</dt>
              <dd>{plant.incoming}</dd>
            </div>
            <div>
              <dt>Waiting</dt>
              <dd>{plant.inputs}</dd>
            </div>
            <div>
              <dt>Processing</dt>
              <dd>{processing(plant)}</dd>
            </div>
            <div>
              <dt>Finished</dt>
              <dd>{plant.stock}</dd>
            </div>
          </dl>
          {plant.queue.map(
            (n, i) =>
              n > 0 && (
                <small key={i}>
                  {n} {name} ready on day {farm.day + i + 1}
                </small>
              ),
          )}
          {needed > 0 && (
            <small className="orderNeed">
              {offer?.name} needs {needed} {name} by day {farm.contract?.due}.
            </small>
          )}
          <div className="actions batchCount">
            <label>
              Batches{' '}
              <input
                className="quantity"
                type="number"
                min={1}
                max={plantCapacity}
                value={quantity}
                onChange={(e) => {
                  setReview(undefined)
                  setQuantity(e.target.value)
                }}
              />
            </label>
            <small>Start up to {dailyLimit} per plant per day. Keep $25 for seed.</small>
          </div>
          <div className="dispatch">
            <button
              className="smallButton"
              disabled={busy || !valid || count > ingredients}
              onClick={() => dispatch('shipment')}
            >
              Ship{valid && count <= ingredients && ' · ' + money(count * freightFee)}
              <small>{ingredients} available</small>
            </button>
            <button
              className="smallButton"
              disabled={busy || !valid || count > ready}
              onClick={() =>
                trade(
                  (f) => processBatches(f, product, count),
                  count +
                    ' ' +
                    name +
                    ' ready day ' +
                    (farm.day + recipe.days) +
                    ' · −' +
                    money(count * recipe.fee),
                )
              }
            >
              Process{valid && count <= ready && ' · ' + money(count * recipe.fee)}
              <small>{ready} available</small>
            </button>
            <button
              className="smallButton"
              disabled={busy || !valid || count > sellable}
              onClick={() => dispatch('sale')}
            >
              Sell{valid && count <= sellable && ' · ' + money(saleValue(farm, product, count))}
              <small>{sellable} available</small>
            </button>
          </div>
          {(!valid || count > plantCapacity) && (
            <small className="warning">Choose a whole number from 1 to {plantCapacity}.</small>
          )}
          {reservedRaw > 0 && (
            <small className="warning" role="status">
              Shipping uses {reservedRaw} {cropName} reserved for {offer?.name}.
            </small>
          )}
          {reservedGoods > 0 && (
            <small className="warning" role="status">
              Selling uses {reservedGoods} {name} reserved for {offer?.name}.
            </small>
          )}
          {reviewing && (
            <div className="actions">
              <button
                className="smallButton"
                disabled={busy}
                onClick={() => dispatch(reviewing, true)}
              >
                {reviewing === 'shipment'
                  ? 'Confirm shipment of ' +
                    count * batchSize +
                    ' ' +
                    cropName +
                    ' · −' +
                    money(count * freightFee)
                  : 'Confirm sale of ' +
                    count +
                    ' ' +
                    name +
                    ' · ' +
                    money(saleValue(farm, product, count))}
              </button>
              <button className="link" onClick={() => setReview(undefined)}>
                Cancel
              </button>
            </div>
          )}
          <div className="actions">
            <button className="smallButton" onClick={() => grow(raw)}>
              Grow {cropName} <ArrowRight />
            </button>
            <button className="link" onClick={() => open('contracts')}>
              {canDeliver(farm) ? 'Order ready' : 'Contracts'} <ArrowRight />
            </button>
            <button className="link" onClick={() => open('stock')}>
              Storage <ArrowRight />
            </button>
          </div>
        </>
      )}
      <div className="actions">
        <Button
          className="primary"
          disabled={busy || (!plant && !!blocked)}
          onClick={() => load(productionScript(product, raw, language))}
        >
          <Code2 /> Load {recipe.plant.toLowerCase()} script
        </Button>
      </div>
      <small>
        Run daily after harvesting. The script builds once, delivers ready orders, sells surplus{' '}
        {name}, processes waiting batches and ships spare {cropName}.
      </small>
    </>
  )
}
