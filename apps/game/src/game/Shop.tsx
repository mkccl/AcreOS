import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  ChevronDown,
  Clock3,
  ClipboardList,
  CloudRain,
  Coins,
  Fuel,
  Gauge,
  LandPlot,
  LayoutGrid,
  LockKeyhole,
  MapPin,
  MoveHorizontal,
  Route,
  ShoppingCart,
  Sprout,
  Tractor,
  Warehouse,
  Wheat,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import type { Trade } from './Business'
import {
  gear,
  buyHarvester,
  harvesterQuote,
  hasWide,
  tractorOrder,
  money,
  passMinutes,
  purchase,
  quote,
  REFILL_MINUTES,
  seedReserve,
  TANK_LITRES,
  tractorModels,
  tractorQuote,
  tractors,
  type Farm,
  type Field,
  type TractorModel,
} from './farm'
import { primaryName } from './machines'
import { harvesterCrops, harvesterIds, machineSpecs, isHarvester } from './harvesters'
import { cropInfo } from './crops'
import { capacity, stored } from './market'
import { outdoors, type ShopItem as Item } from './shopScenes'
import { Showroom } from './Showroom'
import './gameMenu.css'
import './shop.css'

const tractorTip = 'Models unlock for all fields. Upgrades stay with the selected field.'
const all = { title: 'All equipment', icon: LayoutGrid }
const categories = [
  { title: 'Tractors', icon: Tractor, items: tractorModels },
  { title: 'Farm', icon: Warehouse, items: ['field', 'workspace', 'silo', 'farm', 'warehouse'] },
  { title: 'Harvesters', icon: Wheat, items: harvesterIds },
  {
    title: 'Field upgrades',
    icon: Wrench,
    items: ['expand', 'turbo', 'wide', 'drill', 'sensor', 'irrigation', 'greenhouse'],
  },
] as const
const filters = [all, ...categories]
function categoryOf(item: Item) {
  return categories.find((group) => group.items.some((key) => key === item))!
}
function isTractor(item: Item): item is TractorModel {
  return item in tractors
}

function listing(farm: Farm, field: Field, item: Item) {
  if (isTractor(item)) {
    const { code, role, preview } = tractors[item]
    const { price, owned } = tractorQuote(farm, item)
    const equipped = field.tractor === item
    return {
      name: code,
      role,
      preview,
      price,
      status: equipped ? 'Equipped' : item === 'a84' ? 'Starter' : owned ? 'Owned' : '',
      action: equipped ? '' : owned ? 'Equip' : 'Buy & equip',
    }
  }
  if (isHarvester(item)) {
    const { name, price, owned, reason } = harvesterQuote(farm, item)
    const crops = harvesterCrops(item).map((c) => cropInfo[c])
    return {
      name,
      price,
      preview: '/farm/harvesters/' + item + '.webp',
      status: item === 'grain' ? 'Starter' : owned ? 'Owned' : '',
      action: owned ? '' : 'Buy',
      detail: 'Harvests ' + crops.map((c) => c.name.toLowerCase()).join(', ') + '.',
      reason: owned ? '' : reason,
      change: (f: Farm) => buyHarvester(f, item),
      receipt: name + ' purchased · −' + money(price),
    }
  }
  const { name, price, detail, reason, owned } = quote(farm, field, item)
  return {
    name,
    detail,
    preview: item === 'workspace' ? '/shop/workspace.svg' : '/shop/' + item + '-thumb.webp',
    price,
    reason: owned ? '' : reason,
    status: !owned
      ? ''
      : item === 'expand'
        ? 'Max rows'
        : item === 'field'
          ? 'All home fields owned'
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
          {hasWide(field) ? 'Two rows' : 'Single row'}
        </Stat>
      </dl>
      <p className="shopNote">
        {TANK_LITRES} L at 06:00 · {REFILL_MINUTES} min per refill.
        {!wide && field.wide && ' Wide implements stored.'}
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
  initialItem?: Item
  notice?: { text: string; error?: boolean }
  clearNotice: () => void
}

function Workshop({
  farm,
  field,
  busy,
  trade,
  notice,
  clearNotice,
  item,
  entry,
}: ShopProps & {
  item: Item
  entry: ReturnType<typeof listing>
}) {
  const [turbo, setTurbo] = useState(false)
  const [wide, setWide] = useState(false)
  const order = isTractor(item) ? tractorOrder(farm, field, item, turbo, wide) : undefined
  const total = order?.total ?? entry.price
  const action = entry.action || (order?.extras ? 'Buy upgrades' : '')
  const reason = busy
    ? 'Finish or stop the script to make changes.'
    : (order?.reason ?? entry.reason)
  const group = categoryOf(item)
  const harvester = isHarvester(item) ? machineSpecs[item] : undefined
  const farmWide = group.title === 'Farm' || !!harvester
  function buy() {
    if (order) {
      trade(order.change, entry.name + ' on ' + field.name + (total ? ' · −' + money(total) : ''))
    } else if (entry.change) trade(entry.change, entry.receipt)
  }
  return (
    <section className="shopDetails" aria-label="Equipment details">
      <div className="shopInfo">
        <div className="shopType">
          <group.icon />
          {entry.role ??
            (harvester
              ? 'Self-propelled harvester'
              : item === 'workspace'
                ? 'Software'
                : farmWide
                  ? 'Farm expansion'
                  : 'Field upgrade')}
        </div>
        <h2 aria-live="polite">{entry.name}</h2>
        {order && isTractor(item) ? (
          <>
            <fieldset>
              <legend>Configuration</legend>
              {(['turbo', 'wide'] as const).map((key) => {
                const enabled = key !== 'wide' || tractors[item].wide
                const installed = field[key]
                return (
                  <label key={key}>
                    <input
                      type="checkbox"
                      checked={enabled && order.preview[key]}
                      disabled={busy || installed || !enabled}
                      onChange={(e) => {
                        clearNotice()
                        if (key === 'wide') setWide(e.target.checked)
                        else setTurbo(e.target.checked)
                      }}
                    />
                    {gear[key].name}
                    <span>
                      {!enabled
                        ? 'Unavailable'
                        : installed
                          ? 'Installed'
                          : '+' + money(gear[key].price)}
                    </span>
                  </label>
                )
              })}
            </fieldset>
            <TractorSpecs model={item} field={order.preview} />
          </>
        ) : (
          <>
            <p>{entry.detail}</p>
            <dl>
              {harvester ? (
                <>
                  <Stat icon={LandPlot} label="Access">
                    All fields
                  </Stat>
                  <Stat icon={Clock3} label="Time per row">
                    {harvester.pass} min
                  </Stat>
                  <Stat icon={Fuel} label="Fuel per row">
                    {harvester.fuel} L · {harvester.tank} L tank
                  </Stat>
                </>
              ) : item === 'workspace' ? (
                <>
                  <Stat icon={ClipboardList} label="Orders">
                    farm.orders
                  </Stat>
                  <Stat icon={CloudRain} label="Forecast">
                    weather.forecast
                  </Stat>
                  <Stat icon={Fuel} label="Fleet">
                    Fuel and shift time
                  </Stat>
                  <Stat icon={LandPlot} label="Access">
                    All fields
                  </Stat>
                </>
              ) : farmWide ? (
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
                    {primaryName(farm, field)}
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
        {harvester && (
          <p className="shopNote">
            Dispatch and schedule this machine in Fleet. It has its own shift and fuel tank.
          </p>
        )}
        {item === 'workspace' && (
          <p className="shopNote">
            Search the API tab for “computer” to see every command. Each new season starts without
            it.
          </p>
        )}
        {order && <p className="shopNote">{tractorTip}</p>}
        {order && action && (
          <dl className="cost">
            <div>
              <dt>Base price</dt>
              <dd>{entry.price ? money(entry.price) : 'Owned'}</dd>
            </div>
            <div>
              <dt>Options</dt>
              <dd>+{money(order.extras)}</dd>
            </div>
            <div>
              <dt>Total</dt>
              <dd>{money(total)}</dd>
            </div>
          </dl>
        )}
        {notice && (
          <p className="shopReceipt" role={notice.error ? 'alert' : 'status'}>
            {notice.text}
          </p>
        )}
        {action ? (
          <>
            {reason && (
              <p className="shopWarning" id="shop-reason">
                <LockKeyhole />
                {reason}
              </p>
            )}
            <button
              className="shopBuy"
              disabled={!!reason}
              aria-describedby={reason ? 'shop-reason' : undefined}
              aria-label={
                action +
                ' ' +
                entry.name +
                (farmWide ? '' : ' on ' + field.name) +
                (total ? ' for ' + money(total) : '')
              }
              onClick={buy}
            >
              {total > 0 && <ShoppingCart />}
              {action}
              {total > 0 && <strong>{money(total)}</strong>}
            </button>
          </>
        ) : (
          <div className="shopOwned">
            <Check />
            {entry.status}
            {order && ' on ' + field.name}
          </div>
        )}
      </div>
    </section>
  )
}

export function Shop(props: ShopProps) {
  const { farm, field, back, initialItem, choose, clearNotice } = props
  const [selected, setSelected] = useState<Item>(initialItem ?? field.tractor)
  const [details, setDetails] = useState(!!initialItem)
  const [filter, setFilter] = useState(() =>
    initialItem && isHarvester(initialItem) ? filters.indexOf(categoryOf(initialItem)) : 0,
  )
  const current = useRef<HTMLButtonElement>(null)
  const backButton = useRef<HTMLButtonElement>(null)
  const visible = filter ? [categories[filter - 1]] : categories
  const group = categoryOf(selected)
  const items: readonly Item[] = group.items
  function leave() {
    if (!details) return back()
    clearNotice()
    setDetails(false)
  }
  function browse(index: number) {
    setFilter(index)
    const group = categories[index - 1]
    setSelected(!group || group.items === tractorModels ? field.tractor : group.items[0])
  }
  function step(delta: number) {
    clearNotice()
    if (details) setSelected(items[(items.indexOf(selected) + delta + items.length) % items.length])
    else browse((filter + delta + filters.length) % filters.length)
  }
  useEffect(() => {
    if (details) backButton.current?.focus({ preventScroll: true })
    else current.current?.focus()
  }, [details, filter])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (document.querySelector('.gamePage')) return
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') e.preventDefault()
      if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return
      if (e.key === 'Escape') {
        if (!e.repeat) leave()
        return
      }
      if (e.target instanceof HTMLSelectElement) return
      const k = e.key.toLowerCase()
      if (k === 'q' || k === 'e' || (details && (k === 'arrowright' || k === 'arrowleft'))) {
        e.preventDefault()
        step(k === 'q' || k === 'arrowleft' ? -1 : 1)
      } else if (!details && k.startsWith('arrow')) {
        const card = current.current
        if (!card) return
        const buttons = Array.from(card.closest('.shopCatalog')!.querySelectorAll('button'))
        const dx = k === 'arrowleft' ? -1 : k === 'arrowright' ? 1 : 0
        const dy = k === 'arrowup' ? -1 : k === 'arrowdown' ? 1 : 0
        const distance = (b: HTMLButtonElement) => {
          const x = b.offsetLeft - card.offsetLeft,
            y = b.offsetTop - card.offsetTop
          if (dx * x + dy * y <= 0) return Infinity
          return Math.abs(x) * (dx ? 1 : 3) + Math.abs(y) * (dy ? 1 : 3)
        }
        const target = buttons.sort((a, b) => distance(a) - distance(b))[0]
        if (target && Number.isFinite(distance(target))) target.focus()
        e.preventDefault()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const entry = details ? listing(farm, field, selected) : undefined
  const title = !details ? 'Equipment shop' : outdoors(selected) ? 'Farmyard' : 'Workshop'
  return (
    <main className="shopScreen" data-details={details} aria-labelledby="shop-title">
      <header className="menuHeader">
        <button
          ref={backButton}
          className="menuReturn"
          onClick={leave}
          aria-label={details ? 'Back to catalog' : 'Back to farm'}
        >
          <ArrowLeft />
          <span>{details ? 'Catalog' : 'Back to farm'}</span>
        </button>
        <h1 id="shop-title">{title}</h1>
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
      {entry ? (
        <>
          <Showroom item={selected} name={entry.name} step={step} />
          <Workshop key={selected + '-' + field.id} {...props} item={selected} entry={entry} />
        </>
      ) : (
        <>
          <nav className="menuNav" aria-label="Equipment categories">
            {filters.map((g, i) => (
              <button key={g.title} aria-pressed={i === filter} onClick={() => browse(i)}>
                <g.icon />
                {g.title}
              </button>
            ))}
          </nav>
          <section className="shopCatalog" aria-label="Equipment catalog">
            {visible.map((g) => (
              <section
                key={g.title}
                className={g.items === harvesterIds ? 'harvesterCatalog' : undefined}
              >
                <h2>
                  <g.icon />
                  {g.title}
                </h2>
                <div className="shopItems">
                  {g.items.map((item) => {
                    const entry = listing(farm, field, item)
                    return (
                      <button
                        key={item}
                        ref={selected === item ? current : undefined}
                        data-selected={selected === item}
                        onFocus={() => setSelected(item)}
                        onClick={() => {
                          setSelected(item)
                          setDetails(true)
                        }}
                      >
                        <img src={entry.preview} alt="" />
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
                      </button>
                    )
                  })}
                </div>
              </section>
            ))}
          </section>
        </>
      )}
      <footer>
        <button onClick={() => step(-1)}>
          <kbd>Q</kbd>Previous {details ? 'item' : 'category'}
        </button>
        <button onClick={() => step(1)}>
          <kbd>E</kbd>Next {details ? 'item' : 'category'}
        </button>
        {!details && (
          <button onClick={() => setDetails(true)}>
            <kbd>Enter</kbd>Inspect
          </button>
        )}
        <button onClick={leave}>
          <kbd>Esc</kbd>Back
        </button>
      </footer>
    </main>
  )
}
