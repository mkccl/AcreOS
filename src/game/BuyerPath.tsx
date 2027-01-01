import { useState } from 'react'
import {
  ArrowRight,
  Factory,
  Check,
  ChevronDown,
  Map as MapIcon,
  Tractor,
  Trophy,
  Truck,
  X,
} from 'lucide-react'
import { buyerProgress, justCompleted, milestones, type Unlock } from './buyerProgress'
import type { Farm } from './farm'
import { offers } from './market'
import './buyer-path.css'

const icons = { land: MapIcon, equipment: Tractor, order: Truck, plant: Factory }

function UnlockName({ unlock }: { unlock: Unlock }) {
  const Icon = unlock.kind === 'crop' ? undefined : icons[unlock.kind]
  return (
    <li>
      {Icon ? (
        <Icon size={14} aria-hidden="true" />
      ) : (
        <img className="cropIcon" src={'/menu/' + unlock.crop + '.svg'} alt="" />
      )}
      {unlock.name}
    </li>
  )
}

export function BuyerPath({ farm }: { farm: Farm }) {
  const { count, total, left, next, hint, complete } = buyerProgress(farm)
  return (
    <details className="buyerPath" data-complete={complete}>
      <summary>
        <span className="pathTitle">
          {complete && <Trophy size={18} aria-hidden="true" />}
          <b>
            {complete ? `All ${total} buyers supplied` : `${count} of ${total} buyers supplied`}
          </b>
          <span>Day {farm.day}</span>
          <ChevronDown size={16} aria-hidden="true" />
        </span>
        <span className="pathTrack" aria-hidden="true">
          {offers.map((o, i) => (
            <i key={o.id} data-done={i < count} data-next={i + 1 === next?.buyers} />
          ))}
        </span>
        <span className="pathHint">{hint}</span>
      </summary>
      <div className="pathBody">
        <h4>Unlocks</h4>
        <ol className="pathSteps">
          {milestones.map(({ buyers, unlocks }) => (
            <li key={buyers} data-done={count >= buyers}>
              <span className="pathCount">
                {count >= buyers && <Check size={14} aria-label="Reached" />}
                {buyers} {buyers === 1 ? 'buyer' : 'buyers'}
              </span>
              {unlocks.length ? (
                <ul>
                  {unlocks.map((unlock) => (
                    <UnlockName key={unlock.name} unlock={unlock} />
                  ))}
                </ul>
              ) : (
                <span>All buyers supplied</span>
              )}
            </li>
          ))}
        </ol>
        <small>
          Buy land and equipment in the shop. Build plants in Production. Check each order for
          required buildings.
        </small>
        {left.length > 0 && (
          <>
            <h4>Buyers left</h4>
            <ul className="pathBuyers">
              {left.map(({ offer, status }) => (
                <li key={offer.id}>
                  <b>{offer.name}</b>
                  <span>{status}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        <small>
          {farm.deliveries} delivered · {farm.missed} missed. Repeat orders pay, but each buyer
          counts once.
        </small>
      </div>
    </details>
  )
}

// Lives in the field's order card so a win during playback never covers the controls.
export function BuyerWin({ farm, demo, open }: { farm: Farm; demo: boolean; open: () => void }) {
  const count = farm.served.length
  const [seen, setSeen] = useState(count)
  const [won, setWon] = useState(false)
  if (count !== seen) {
    setSeen(count)
    setWon(justCompleted(seen, count) || (demo && farm.served.at(-1) === 'supermarket'))
  }
  return (
    <div role="status">
      {won && (
        <div className="buyerWin">
          <button
            onClick={() => {
              setWon(false)
              open()
            }}
          >
            <Trophy size={16} aria-hidden="true" />
            <span>
              {count === offers.length
                ? 'All ' + count + ' buyers supplied'
                : 'Demo complete · Supermarket supplied'}
            </span>
            <ArrowRight size={15} aria-hidden="true" />
          </button>
          <button aria-label="Dismiss" title="Dismiss" onClick={() => setWon(false)}>
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  )
}
