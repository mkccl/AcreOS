import { Package, Snowflake, Truck, Wind } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CropIcon, type BusinessProps } from './Business'
import { eventNames, FROST_MOISTURE, rushOrder, upcomingEvents, type FarmEvent } from './events'
import { cropInfo } from './crops'
import { money, type Farm } from './farm'
import { activeOffer, canDeliverRush, deliverRush } from './market'

export const eventIcons = { frost: Snowflake, gale: Wind, rush: Package }
const advice = {
  frost: `Water growing rows to ${FROST_MOISTURE} moisture`,
  gale: 'Harvest ripe rows and park',
}

function when({ kind, day }: FarmEvent, today: number) {
  const left = day - today
  if (kind === 'rush') return left ? 'by day ' + day : 'due today'
  return left ? (left === 1 ? 'tomorrow night' : 'in ' + left + ' nights') : 'tonight'
}

/** The same announcements scripts read from farm.events. */
export function EventNotices({
  farm,
  open,
}: {
  farm: Farm
  open: (tab: 'fields' | 'contracts') => void
}) {
  return upcomingEvents(farm).map((event) => {
    const Icon = eventIcons[event.kind]
    const { rush } = event
    return (
      <button
        key={event.day}
        className="jobLink eventNotice"
        data-kind={event.kind}
        data-now={event.day === farm.day}
        onClick={() => open(rush ? 'contracts' : 'fields')}
      >
        <Icon />
        <span>
          <b>
            {eventNames[event.kind]} {when(event, farm.day)}
          </b>
          <small>
            {rush
              ? rush.crates +
                ' ' +
                cropInfo[rush.crop].name.toLowerCase() +
                ' · ' +
                money(rush.reward)
              : advice[event.kind as 'frost' | 'gale']}
          </small>
        </span>
      </button>
    )
  })
}

export function RushOrder({ farm, busy, trade }: Pick<BusinessProps, 'farm' | 'busy' | 'trade'>) {
  const event = rushOrder(farm)
  if (!event?.rush) return null
  const { crop, crates, reward } = event.rush
  const stock = farm.stock[crop]
  const reserved = activeOffer(farm)?.needs[crop] ?? 0
  return (
    <section className="currentOrder" aria-label="Rush order">
      <div className="lineTitle">
        <h3>Rush order</h3>
        <strong>{money(reward)}</strong>
      </div>
      <div className="cargo">
        <span>
          <CropIcon crop={crop} /> {cropInfo[crop].name}
        </span>
        <span>
          {Math.min(stock, crates)}/{crates} ready
        </span>
      </div>
      <div className="orderDate">
        {event.day === farm.day ? 'Due today' : 'Due day ' + event.day} · runs beside your contract
      </div>
      {canDeliverRush(farm) && (
        <>
          {reserved > 0 && stock - crates < reserved && (
            <small className="warning">Uses crates your contract needs.</small>
          )}
          <div className="actions">
            <Button
              className="primary"
              disabled={busy}
              onClick={() => trade(deliverRush, 'Rush order delivered · +' + money(reward))}
            >
              <Truck /> Deliver for {money(reward)}
            </Button>
          </div>
        </>
      )}
    </section>
  )
}
