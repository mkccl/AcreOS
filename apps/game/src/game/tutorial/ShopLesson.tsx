import { useState } from 'react'
import { RotateCcw, ShoppingCart } from 'lucide-react'
import { initial, money, passMinutes, purchase, quote, seedReserve } from '../farm'
import type { TutorialLevel } from './levels'

export function ShopLesson({ level }: { level: TutorialLevel }) {
  const [farm, setFarm] = useState(() => initial())
  const field = farm.fields[0]
  const item = quote(farm, field, 'turbo')
  return (
    <>
      <p>
        Open <b>Shop</b> at the bottom of the field or select your balance. Choose the active field, then{' '}
        <b>Field upgrades</b> and <b>{item.name}</b>.
        {level === 'beginner' && ' Try buying it here and watch the time it takes to work a row.'}
      </p>
      <section className="practiceShop" aria-label="Practice shop">
        <img src="/shop/turbo-thumb.webp" alt="" />
        <div>
          <b>
            {item.name} · {money(item.price)}
          </b>
          <p>{item.detail}</p>
          <span>
            {field.name} · {passMinutes(field)} min per row
          </span>
        </div>
        <p role="status">
          {item.owned && 'Installed! '}
          Balance {money(farm.balance)} · {money(seedReserve(farm))} reserved for wheat seed
        </p>
        {item.owned ? (
          <button onClick={() => setFarm(initial())}>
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
        Upgrades stay on the selected field. New tractor models unlock for all fields.
        {level !== 'expert' && ' The shop keeps enough cash to plant wheat on every row.'}
      </p>
    </>
  )
}
