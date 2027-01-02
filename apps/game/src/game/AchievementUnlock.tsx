import { useEffect, useRef, type RefObject } from 'react'
import { cn } from '@/lib/utils'
import { Lettering, Packet } from './AchievementArt'
import { findAchievement, isRare, titleOf, type AchievementId } from './achievements'

const SHOW_MS = 7000
const list = new Intl.ListFormat('en-GB')

// Lies over the field without taking focus or stopping the run. Packets then fly into the
// dock's rack button, which keeps them marked as new.
export function AchievementUnlock({
  ids,
  rack,
  done,
  open,
}: {
  ids: readonly AchievementId[]
  rack: RefObject<HTMLButtonElement | null>
  done: () => void
  open: (id?: AchievementId) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const finish = useRef(done)
  finish.current = done
  const found = ids.map((id) => findAchievement(id)!)
  const [first] = found
  const rare = isRare(first)
  const size = Math.round(62 * Math.min(1, 12 / Math.max(...first.title.map((t) => t.length))))

  useEffect(() => {
    let left = SHOW_MS
    let leaving = false
    const timer = window.setInterval(() => {
      const element = root.current
      if (!element || leaving || document.hidden) return
      // Keep the note while the player is reading it or about to press its button.
      if (element.querySelector('.unlockNote:hover, :focus-visible')) return
      left -= 250
      if (left > 0) return
      leaving = true
      window.clearInterval(timer)
      const target = rack.current?.getBoundingClientRect()
      const packets = element.querySelectorAll<HTMLElement>('.unlockPacket')
      if (!target || window.matchMedia('(prefers-reduced-motion: reduce)').matches)
        return finish.current()
      element.classList.add('leaving')
      const flights = Array.from(packets, (packet, i) => {
        const from = packet.getBoundingClientRect()
        const x = target.x + target.width / 2 - from.x - from.width / 2
        const y = target.y + target.height / 2 - from.y - from.height / 2
        return packet.animate(
          [
            { translate: '0 0', scale: 1 },
            { translate: '0 -18px', scale: 1, offset: 0.25 },
            { translate: `${x}px ${y}px`, scale: 0.12 },
          ],
          { duration: 520, delay: i * 110, easing: 'ease-in', fill: 'both' },
        ).finished
      })
      void Promise.allSettled(flights).then(() => {
        if (root.current) finish.current()
      })
    }, 250)
    return () => window.clearInterval(timer)
  }, [])

  const several = found.length > 1
  const note = (
    <div className="unlockNote">
      {several && <b>{found.length} new packets</b>}
      <p>{several ? list.format(found.map(titleOf)) : first.earned}</p>
      <button className="smallButton" onClick={() => open(several ? undefined : first.id)}>
        {several ? 'Open rack' : 'Share'}
      </button>
    </div>
  )
  return (
    <div ref={root} className={cn('unlock', rare && 'goldenHour', first.tier === 'Oops' && 'storm')}>
      <span className="sr-only" role="status">
        Achievement unlocked: {list.format(found.map(titleOf))}
      </span>
      {rare ? (
        <>
          <div className="unlockDusk" />
          <div className="unlockBand">
            <div className="unlockSky" />
            <div className="unlockShade" />
            <div className="unlockTitle">
              <Lettering achievement={first} line={0} size={size} />
              <Lettering achievement={first} line={1} size={size} />
            </div>
            {note}
            <div className="unlockPacket">
              <Packet achievement={first} width={170} />
            </div>
          </div>
        </>
      ) : (
        <>
          <div className={cn('unlockHand', several && 'several')}>
            {found.map((achievement) => (
              <div className="unlockPacket" key={achievement.id}>
                <Packet achievement={achievement} width={200} />
              </div>
            ))}
            {!several && Array.from({ length: 6 }, (_, i) => <i key={i} className="unlockSeed" />)}
          </div>
          {note}
        </>
      )}
    </div>
  )
}
