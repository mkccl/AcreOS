import { useState } from 'react'
import { ChartNoAxesColumn, ChevronDown } from 'lucide-react'
import { cashStatement } from './cashFlow'
import { money, seedReserve, type Farm } from './farm'
import { upkeep } from './growing'
import { hasRule } from './seasons'
import './cash-flow.css'

const signed = (amount: number) =>
  (amount > 0 ? '+' : amount < 0 ? '−' : '') + money(Math.abs(amount))

export function CashFlow({ farm }: { farm: Farm }) {
  const [picked, setPicked] = useState<number>()
  const { days, totals, net } = cashStatement(farm)
  const current = days.at(-1)!
  const selected = days.find((d) => d.day === picked)
  const amounts = selected ?? totals
  const change = selected?.net ?? net
  const highest = Math.max(1, ...days.flatMap((d) => [d.income, d.costs]))
  const reserve = seedReserve(farm)
  return (
    <details className="cashFlow">
      <summary>
        <ChartNoAxesColumn size={17} /> Cash flow
        <span>
          Today <strong data-loss={current.net < 0}>{signed(current.net)}</strong>
        </span>
        <ChevronDown size={16} />
      </summary>
      {farm.cashFlow?.length ? (
        <>
          <div className="flowHeading">
            <b>{days.length === 1 ? 'Day ' + farm.day : 'Days ' + days[0].day + '–' + farm.day}</b>
            <span>Income</span>
            <span>Spending</span>
          </div>
          <div className="flowChart" role="group" aria-label="Daily income and spending">
            {days.map((day) => (
              <button
                key={day.day}
                aria-pressed={selected === day}
                title={'Day ' + day.day + ' · ' + signed(day.net)}
                aria-label={
                  'Day ' +
                  day.day +
                  ', income ' +
                  money(day.income) +
                  ', spending ' +
                  money(day.costs)
                }
                onClick={() => setPicked(selected === day ? undefined : day.day)}
              >
                <span aria-hidden="true">
                  <i
                    style={{
                      height: (day.income * 100) / highest + '%',
                      minHeight: day.income ? 2 : 0,
                    }}
                  />
                  <i
                    style={{
                      height: (day.costs * 100) / highest + '%',
                      minHeight: day.costs ? 2 : 0,
                    }}
                  />
                </span>
                {day.day === farm.day ? 'Today' : 'D' + day.day}
              </button>
            ))}
          </div>
          <div className="flowHeading">
            <b>{selected ? 'Day ' + selected.day : 'Period total'}</b>
            {selected ? (
              <button className="link" onClick={() => setPicked(undefined)}>
                Show total
              </button>
            ) : (
              <small>Select a day for details</small>
            )}
          </div>
          <dl aria-live="polite">
            <div>
              <dt>Contracts</dt>
              <dd>{signed(amounts.orders)}</dd>
            </div>
            <div>
              <dt>Market sales</dt>
              <dd>{signed(amounts.sales)}</dd>
            </div>
            {!!amounts.aid && (
              <div>
                <dt>Wheat seed aid</dt>
                <dd>{signed(amounts.aid)}</dd>
              </div>
            )}
            {!!amounts.devFunds && (
              <div>
                <dt>Developer funds</dt>
                <dd>{signed(amounts.devFunds)}</dd>
              </div>
            )}
            <div>
              <dt>Seeds</dt>
              <dd>{signed(-amounts.seed)}</dd>
            </div>
            <div>
              <dt>Land & equipment</dt>
              <dd>{signed(-amounts.purchases)}</dd>
            </div>
            <div>
              <dt>Operating costs</dt>
              <dd>{signed(-amounts.operations)}</dd>
            </div>
            <div>
              <dt>Net change</dt>
              <dd>
                <strong data-loss={change < 0}>{signed(change)}</strong>
              </dd>
            </div>
            <div>
              <dt>{selected && selected.day !== farm.day ? 'Closing balance' : 'Balance'}</dt>
              <dd>{money(selected?.closing ?? farm.balance)}</dd>
            </div>
          </dl>
        </>
      ) : (
        <p>
          No recorded payments in the last seven days. Sell crops, deliver an order or make a
          purchase to start tracking cash.
        </p>
      )}
      <small>
        Tonight’s upkeep · {money(upkeep(farm))} at current balance, booked under operating costs.{' '}
        {hasRule(farm, 'upkeep')
          ? 'High upkeep active: from day 1, each row costs $32 plus $70 if it has a greenhouse and $16 if irrigated.'
          : 'After three buyers, each row costs $16 plus $35 if it has a greenhouse and $8 if irrigated.'}{' '}
        Wheat seed money is protected. With no crops or paid seed in the ground, aid tops you up to
        $25 overnight.
      </small>
      <small>
        {money(Math.max(0, farm.balance - reserve))} available for upgrades today after setting
        aside {money(reserve)} for wheat seed.
      </small>
    </details>
  )
}
