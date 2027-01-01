import { useState } from 'react'
import { RotateCcw, ShoppingCart } from 'lucide-react'
import { initial, money, passMinutes, purchase, quote, seedReserve } from '../farm'

export function ShopLesson() {
  const [start] = useState(() => initial())
  const [farm, setFarm] = useState(start)
  const field = farm.fields[0]
  const item = quote(farm, field, 'turbo')
  return (
    <>
      <p>
        Open <b>Shop</b> below the field or select your balance. Choose your field, then{' '}
        <b>Field upgrades</b> and <b>{item.name}</b>. Try it here to see how much faster you can
        work a row.
      </p>
      <section className="practiceShop" aria-label="Practice shop">
        <img src="/shop/turbo-thumb.webp" alt="" />
        <div>
          <b>
            {item.name} · {money(item.price)}
          </b>
          <p>{item.detail}</p>
          <span>
            {field.name} · {item.owned && `${passMinutes(start.fields[0])} → `}
            {passMinutes(field)} min per row
          </span>
        </div>
        <p role="status">
          {item.owned && 'Installed! '}
          Balance {money(farm.balance)} · {money(seedReserve(farm))} reserved for wheat seed
        </p>
        {item.owned ? (
          <button onClick={() => setFarm(start)}>
            <RotateCcw /> Reset
          </button>
        ) : (
          <button
            disabled={!!item.reason}
            onClick={() => setFarm(purchase(farm, field.id, 'turbo'))}
          >
            <ShoppingCart /> {item.reason || 'Practice buy · ' + money(item.price)}
          </button>
        )}
      </section>
      <p>
        Upgrades apply to one field. New tractors unlock for all fields. The shop sets aside enough
        cash for wheat seed.
      </p>
    </>
  )
}
