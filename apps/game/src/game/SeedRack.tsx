import { useEffect, useRef, useState } from 'react'
import { detailsOf } from './achievementShare'
import { Packet, ShareCard } from './AchievementArt'
import {
  achievements,
  earnedRecord,
  goalProgress,
  shelves,
  titleOf,
  type Achievements,
  type AchievementId,
} from './achievements'
import type { Farm, Program } from './farm'

export function SeedRack({
  state,
  farm,
  farmName,
  programs,
  selected,
  select,
}: {
  state: Achievements
  farm: Farm
  farmName: string
  programs: readonly Program[]
  selected?: AchievementId
  select: (id?: AchievementId) => void
}) {
  const [showFarm, setShowFarm] = useState(true)
  const [showSeed, setShowSeed] = useState(true)
  const packets = achievements.map((achievement) => {
    const earned = earnedRecord(state, achievement.id)
    const secret = !earned && achievement.tier === 'Oops'
    const goal = earned ? undefined : goalProgress(achievement.id, state, farm, programs)
    return {
      achievement,
      earned,
      goal,
      state: earned ? ('earned' as const) : secret ? ('secret' as const) : ('sealed' as const),
      name: secret ? 'Secret packet' : titleOf(achievement),
    }
  })
  const open = packets.find((p) => p.achievement.id === selected)
  const found = packets.filter((p) => p.earned).length
  const drawer = useRef<HTMLElement>(null)
  // The card is taller than what is left below the rack on most screens.
  useEffect(() => {
    if (selected) drawer.current?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const details = open && (
    <section ref={drawer} id="rack-drawer" className="rackDrawer" aria-label={open.name}>
      {open.earned ? (
        <>
          <ShareCard
            achievement={open.achievement}
            details={detailsOf(open.earned, showFarm ? farmName : undefined, showSeed)}
          />
          <div className="shareOptions">
            <label>
              <input
                type="checkbox"
                checked={showFarm}
                onChange={(e) => setShowFarm(e.target.checked)}
              />
              Farm name
            </label>
            {open.earned.seed && (
              <label>
                <input
                  type="checkbox"
                  checked={showSeed}
                  onChange={(e) => setShowSeed(e.target.checked)}
                />
                Farm seed
              </label>
            )}
          </div>
        </>
      ) : (
        <div className="sealedPacket">
          <Packet
            achievement={open.achievement}
            state={open.state}
            progress={open.goal && open.goal.value / open.goal.total}
            width={130}
          />
          <div>
            <h2>{open.name}</h2>
            <p>{open.achievement.goal}</p>
            {open.goal && (
              <>
                <div className="meter" aria-hidden="true">
                  <span style={{ width: (100 * open.goal.value) / open.goal.total + '%' }} />
                </div>
                <small>
                  {open.goal.value.toLocaleString('en-US')} of{' '}
                  {open.goal.total.toLocaleString('en-US')} {open.goal.unit}
                </small>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  )

  return (
    <div className="seedRack">
      <p>
        {found} of {packets.length} packets found on {farmName}. Open one to share it or to see its
        goal.
      </p>
      {shelves.map((shelf) => {
        const row = packets.filter((p) => p.achievement.shelf === shelf)
        return (
          <section key={shelf} className="rackShelf" aria-label={shelf}>
            <div className="rackRow">
              {row.map(({ achievement, earned, goal, state, name }) => (
                <button
                  key={achievement.id}
                  className="rackSlot"
                  aria-expanded={achievement.id === selected}
                  aria-controls={achievement.id === selected ? 'rack-drawer' : undefined}
                  aria-label={
                    name +
                    (earned
                      ? earned.unseen
                        ? ', new'
                        : ', found'
                      : state === 'sealed'
                        ? ', not found yet'
                        : '')
                  }
                  onClick={() => select(achievement.id === selected ? undefined : achievement.id)}
                >
                  <Packet
                    achievement={achievement}
                    state={state}
                    progress={goal && goal.value / goal.total}
                    width={160}
                  />
                  {earned?.unseen && <span className="rackNew">New</span>}
                </button>
              ))}
            </div>
            <div className="rackRail">
              <h3>{shelf}</h3>
              <span>
                {row.filter((p) => p.earned).length} of {row.length}
              </span>
            </div>
            {open?.achievement.shelf === shelf && details}
          </section>
        )
      })}
    </div>
  )
}
