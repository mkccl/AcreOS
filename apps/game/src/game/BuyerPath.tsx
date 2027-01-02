import { useState } from 'react'
import {
  ArrowRight,
  Award,
  Factory,
  Flame,
  Check,
  ChevronDown,
  Map as MapIcon,
  Tractor,
  Trophy,
  Truck,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { buyerProgress, justCompleted, milestones, type Unlock } from './buyerProgress'
import type { Farm } from './farm'
import { offers } from './market'
import {
  activeRules,
  formatRuleList,
  recordedSeasons,
  seasonMastery,
  seasonNumber,
  seasonRuleIds,
  seasonRuleInfo,
  seasonStars,
} from './seasons'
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

export function BuyerPath({
  farm,
  onStartSeason,
}: {
  farm: Farm
  onStartSeason?: () => void
}) {
  const { count, total, left, next, hint, complete } = buyerProgress(farm)
  const season = seasonNumber(farm)
  const rules = activeRules(farm)
  const history = recordedSeasons(farm, total)
  const mastery = seasonMastery(history)
  const showSeasonMeta = season > 1 || rules.length > 0 || history.length > 0

  return (
    <div className="buyerPathWrap">
      <details className="buyerPath" data-complete={complete}>
        <summary>
          <span className="pathTitle">
            {complete && <Trophy size={18} aria-hidden="true" />}
            <b>
              {complete ? `All ${total} buyers supplied` : `${count} of ${total} buyers supplied`}
            </b>
            {season > 1 && <span className="seasonBadge">Season {season}</span>}
            <span>Day {farm.day}</span>
            <ChevronDown size={16} aria-hidden="true" />
          </span>
          <span className="pathTrack" aria-hidden="true">
            {offers.map((o, i) => (
              <i key={o.id} data-done={i < count} data-next={i + 1 === next?.buyers} />
            ))}
          </span>
          <span className="pathHint">{hint}</span>
          {rules.length > 0 && (
            <span className="pathRules">
              <Flame size={13} aria-hidden="true" />
              {rules.map((id) => seasonRuleInfo[id].name).join(' · ')}
            </span>
          )}
        </summary>
        <div className="pathBody">
          {rules.length > 0 && (
            <div className="activeRulesList">
              <h4>
                Season {season} rules ({seasonStars(rules.length)})
              </h4>
              <ul>
                {rules.map((id) => (
                  <li key={id}>
                    <b>{seasonRuleInfo[id].name}</b> — {seasonRuleInfo[id].effect}
                  </li>
                ))}
              </ul>
            </div>
          )}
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
          {showSeasonMeta && history.length > 0 && (onStartSeason || season > 1) && (
            <div className="seasonHistory">
              <h4>
                Completed seasons ({history.length})
                {mastery.mastered && (
                  <span className="masterBadge">
                    <Award size={13} aria-hidden="true" /> Master Season
                  </span>
                )}
              </h4>
              <div className="ruleMastery" aria-label="Mastered season rules">
                {seasonRuleIds.map((id) => {
                  const done = mastery.clearedRules.includes(id)
                  return (
                    <span key={id} data-cleared={done}>
                      {done && <Check size={12} aria-hidden="true" />}
                      {seasonRuleInfo[id].name}
                    </span>
                  )
                })}
              </div>
              <small>
                {mastery.mastered
                  ? `All ${seasonRuleIds.length} rules cleared together! Fastest win: Day ${mastery.fastestDays}.`
                  : mastery.bestRuleCount > 0
                    ? `Best difficulty: ${mastery.bestRuleCount} of ${seasonRuleIds.length} rules (${seasonStars(mastery.bestRuleCount)}). Clear all ${seasonRuleIds.length} together for Master Season.`
                    : !complete && rules.length > 0
                      ? `Supply all ${total} buyers in Season ${season} to record ${seasonStars(rules.length)} (${rules.length} ${rules.length === 1 ? 'rule' : 'rules'}).`
                      : `Clear harder rule combinations to earn stars and master all ${seasonRuleIds.length} rules.`}
              </small>
              <ol className="seasonRecords">
                {history.map((record) => (
                  <li key={record.season}>
                    <b>
                      Season {record.season}
                      {record.rules.length > 0 && ' ' + seasonStars(record.rules.length)}
                    </b>
                    <span>{formatRuleList(record.rules)}</span>
                    <small>Day {record.days}</small>
                  </li>
                ))}
              </ol>
            </div>
          )}
          <small>
            {farm.deliveries} delivered · {farm.missed} missed. Repeat orders pay, but each buyer
            counts once.
          </small>
        </div>
      </details>
      {complete && onStartSeason && (
        <div className="newSeasonOffer">
          <div>
            <b>Ready for Season {season + 1}?</b>
            <small>
              Keep your scripts and replay from Day 1 with harder rules. Your finished farm stays
              safe when you start the season in a new save.
            </small>
          </div>
          <Button className="primary" onClick={onStartSeason}>
            <Flame size={15} /> Start a new season
          </Button>
        </div>
      )}
    </div>
  )
}

// Lives in the field's order card so a win during playback never covers the controls.
export function BuyerWin({ farm, demo, open }: { farm: Farm; demo: boolean; open: () => void }) {
  const count = farm.served.length
  const [seen, setSeen] = useState(count)
  const [won, setWon] = useState(false)
  const season = seasonNumber(farm)
  if (count !== seen) {
    setSeen(count)
    setWon(justCompleted(seen, count) || (demo && farm.served.at(-1) === 'cooperative'))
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
                ? season > 1
                  ? `Season ${season} complete · All ${count} buyers supplied`
                  : `All ${count} buyers supplied`
                : 'Demo complete · Growers’ co-op supplied'}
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
