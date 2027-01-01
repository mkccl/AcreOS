import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Coins,
  Fuel,
  Gauge,
  LandPlot,
  LockKeyhole,
  MapPin,
  MoveHorizontal,
  Route,
  ShoppingCart,
  Sprout,
  Tractor,
  Warehouse,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import type { Trade } from './Business'
import {
  equipTractor,
  money,
  passMinutes,
  purchase,
  quote,
  REFILL_MINUTES,
  seedReserve,
  TANK_LITRES,
  tractorModels,
  tractorName,
  tractorQuote,
  tractors,
  type Farm,
  type Field,
  type Purchase,
  type TractorModel,
} from './farm'
import { capacity, stored } from './market'
import './shop.css'

type Item = TractorModel | Purchase
const tractorTip = 'Buy once for all fields. Switch for free and keep your upgrades.'
const categories = [
  { title: 'Tractors', icon: Tractor, items: tractorModels },
  {
    title: 'Field upgrades',
    icon: Wrench,
    items: ['expand', 'turbo', 'wide', 'sensor', 'irrigation', 'greenhouse'],
  },
  { title: 'Farm', icon: Warehouse, items: ['field', 'silo'] },
] as const
function isTractor(item: Item): item is TractorModel {
  return item in tractors
}

function listing(farm: Farm, field: Field, item: Item) {
  if (isTractor(item)) {
    const { code, role, preview } = tractors[item]
    const { price, reason, owned } = tractorQuote(farm, item)
    const equipped = field.tractor === item
    return {
      name: code,
      role,
      preview,
      price,
      reason,
      status: equipped ? 'Equipped' : item === 'a84' ? 'Starter' : owned ? 'Owned' : '',
      action: equipped ? '' : owned ? 'Equip' : 'Buy & equip',
      change: (f: Farm) => equipTractor(f, field.id, item),
      receipt: code + ' equipped on ' + field.name + (owned ? '' : ' · −' + money(price)),
    }
  }
  const { name, price, detail, reason, owned } = quote(farm, field, item)
  return {
    name,
    detail,
    preview: '/shop/' + item + '-thumb.webp',
    price,
    reason: owned ? '' : reason,
    status: !owned
      ? ''
      : item === 'expand'
        ? 'Max rows'
        : item === 'field'
          ? 'All fields owned'
          : 'Owned',
    action: owned ? '' : 'Buy',
    change: (f: Farm) => purchase(f, field.id, item),
    receipt: name + ' purchased · −' + money(price),
  }
}

function Stat({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon
  label: string
  children: React.ReactNode
}) {
  return (
    <div>
      <dt>
        <Icon />
        {label}
      </dt>
      <dd>{children}</dd>
    </div>
  )
}

function TractorSpecs({ model, field }: { model: TractorModel; field: Field }) {
  const { hp, fuel, travel, attach, wide, pass } = tractors[model]
  return (
    <>
      <dl className="tractorSpecs">
        <Stat icon={Gauge} label="Power">
          {hp} HP
        </Stat>
        <Stat icon={Fuel} label="Fuel per pass">
          {fuel} L
        </Stat>
        <Stat icon={Clock3} label="Time per pass">
          {field.turbo && <s>{pass}</s>} {passMinutes({ ...field, tractor: model })} min
        </Stat>
        <Stat icon={Route} label="Travel time">
          {travel} min
        </Stat>
        <Stat icon={ArrowLeftRight} label="Hitch time">
          {attach} min
        </Stat>
        <Stat icon={MoveHorizontal} label="Implements">
          {wide ? 'Wide compatible' : 'Single row'}
        </Stat>
      </dl>
      <p className="shopNote">
        {field.turbo && 'Engine upgrade applied. '}
        {TANK_LITRES} L at 06:00 · {REFILL_MINUTES} min per refill.
        {wide && ' Wide implements sold separately.'}
      </p>
    </>
  )
}

type ShopProps = {
  farm: Farm
  field: Field
  busy: boolean
  trade: Trade
  choose: (id: number) => void
  back: () => void
  initialItem: Item
  notice?: { text: string; error?: boolean }
  clearNotice: () => void
}

export function Shop({
  farm,
  field,
  busy,
  trade,
  choose,
  back,
  initialItem,
  notice,
  clearNotice,
}: ShopProps) {
  const [selected, setSelected] = useState(initialItem)
  const category = categories.find(({ items }) => items.some((item) => item === selected))!
  const items: readonly Item[] = category.items
  const index = items.indexOf(selected)
  const product = listing(farm, field, selected)
  const selectedCard = useRef<HTMLButtonElement>(null)
  const farmWide = selected === 'field' || selected === 'silo'

  useEffect(() => {
    const card = selectedCard.current!
    const row = card.parentElement!
    const left = card.offsetLeft - row.scrollLeft
    if (left < 0 || left + card.offsetWidth > row.clientWidth)
      row.scrollLeft = card.offsetLeft - (row.clientWidth - card.offsetWidth) / 2
    if (row.contains(document.activeElement)) card.focus({ preventScroll: true })
  }, [selected])

  function select(item: Item) {
    if (selected === item) return
    clearNotice()
    setSelected(item)
  }
  function browse(group: (typeof categories)[number]) {
    if (group !== category) select(group.items === tractorModels ? field.tractor : group.items[0])
  }
  function step(delta: number) {
    select(items[(index + delta + items.length) % items.length])
  }
  return (
    <main
      className="shopScreen"
      aria-labelledby="shop-title"
      onKeyDown={(e) => {
        if (e.target instanceof HTMLSelectElement || e.altKey || e.ctrlKey || e.metaKey) return
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault()
          step(e.key === 'ArrowRight' ? 1 : -1)
        }
      }}
    >
      <header className="shopHeader">
        <button className="shopBack" onClick={back} aria-label="Back to farm" autoFocus>
          <ArrowLeft />
          <span>Back to farm</span>
        </button>
        <h1 id="shop-title">Equipment shop</h1>
        <label className="shopField">
          <MapPin />
          <select
            aria-label="Active field"
            value={field.id}
            disabled={farm.fields.length === 1}
            onChange={(e) => {
              clearNotice()
              choose(Number(e.target.value))
            }}
          >
            {farm.fields.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          {farm.fields.length > 1 && <ChevronDown />}
        </label>
        <div className="shopFunds">
          <strong>
            <Coins />
            {money(farm.balance)}
          </strong>
          <span title="Reserved to plant wheat on all your land">
            <Sprout />
            {money(seedReserve(farm))} for seed
          </span>
        </div>
      </header>

      <div className="showroom">
        <img key={selected} src={'/shop/' + selected + '.webp'} alt={product.name} />
        <button aria-label="Previous item" onClick={() => step(-1)}>
          <ChevronLeft />
        </button>
        <button aria-label="Next item" onClick={() => step(1)}>
          <ChevronRight />
        </button>
      </div>

      <section className="shopCatalog" aria-label="Equipment catalog">
        <nav aria-label="Equipment categories">
          {categories.map((group) => (
            <button
              key={group.title}
              aria-pressed={group === category}
              onClick={() => browse(group)}
            >
              <group.icon />
              {group.title}
            </button>
          ))}
          {isTractor(selected) && <p className="shopNote">{tractorTip}</p>}
          <span>
            {index + 1} / {items.length}
          </span>
        </nav>
        <div className="shopItems" data-upgrades={!isTractor(selected) && !farmWide}>
          {items.map((item) => {
            const entry = listing(farm, field, item)
            return (
              <button
                key={item}
                ref={selected === item ? selectedCard : undefined}
                aria-pressed={selected === item}
                onClick={() => select(item)}
              >
                <img src={entry.preview} alt="" />
                <span>
                  <b>
                    {entry.name}
                    {entry.role && <em> · {entry.role}</em>}
                  </b>
                  {entry.status ? (
                    <small>
                      <Check />
                      {entry.status}
                    </small>
                  ) : (
                    <strong>{money(entry.price)}</strong>
                  )}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <section className="shopDetails" aria-label="Equipment details">
        <div className="shopInfo">
          <div className="shopType">
            <category.icon />
            {product.role ?? (farmWide ? 'Farm expansion' : 'Field upgrade')}
          </div>
          <h2 aria-live="polite">{product.name}</h2>
          {isTractor(selected) ? (
            <TractorSpecs model={selected} field={field} />
          ) : (
            <>
              <p>{product.detail}</p>
              <dl>
                {farmWide ? (
                  <>
                    <Stat icon={LandPlot} label="Fields">
                      {farm.fields.length}
                    </Stat>
                    <Stat icon={Warehouse} label="Storage">
                      {stored(farm)} / {capacity(farm)} crates
                    </Stat>
                  </>
                ) : (
                  <>
                    <Stat icon={MapPin} label="Field">
                      {field.name}
                    </Stat>
                    <Stat icon={Tractor} label="Tractor">
                      {tractorName(field)}
                    </Stat>
                    <Stat icon={LandPlot} label="Rows">
                      {field.rows.length}
                    </Stat>
                  </>
                )}
              </dl>
            </>
          )}
        </div>
        <div className="shopCheckout">
          {isTractor(selected) && <p className="shopNote">{tractorTip}</p>}
          {notice && (
            <p className="shopReceipt" role={notice.error ? 'alert' : 'status'}>
              {notice.text}
            </p>
          )}
          {product.action ? (
            <>
              {(busy || product.reason) && (
                <p className="shopWarning" id="shop-reason">
                  <LockKeyhole />
                  {busy ? 'Finish or stop the script to make changes.' : product.reason}
                </p>
              )}
              <button
                className="shopBuy"
                disabled={busy || !!product.reason}
                aria-describedby={busy || product.reason ? 'shop-reason' : undefined}
                aria-label={
                  product.action +
                  ' ' +
                  product.name +
                  (farmWide ? '' : ' on ' + field.name) +
                  (product.price ? ' for ' + money(product.price) : '')
                }
                onClick={() => {
                  trade(product.change, product.receipt)
                  selectedCard.current?.focus({ preventScroll: true })
                }}
              >
                {product.price > 0 && <ShoppingCart />}
                {product.action}
                {product.price > 0 && <strong>{money(product.price)}</strong>}
              </button>
            </>
          ) : (
            <div className="shopOwned">
              <Check />
              {product.status}
              {isTractor(selected) && ' on ' + field.name}
            </div>
          )}
        </div>
      </section>
    </main>
  )
}
