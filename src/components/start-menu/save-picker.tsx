import { useEffect, useRef, useState } from 'react'

import { PixelButton } from '@/components/ui/pixel-button'
import { readFarm, slotLabel, slots, type Farm, type Slot } from '@/lib/saves'

function loadSlots() {
  return slots.map((slot) => {
    try {
      return readFarm(slot)
    } catch {
      return 'unavailable' as const
    }
  })
}

type SavePickerProps = {
  dialogOpen: boolean
  selected: Slot
  setSelected: (slot: Slot) => void
  onSelect: (slot: Slot, farm: Farm | null) => void
}

export function SavePicker({ dialogOpen, selected, setSelected, onSelect }: SavePickerProps) {
  const [farms, setFarms] = useState<ReturnType<typeof loadSlots>>()
  const buttons = useRef<HTMLDivElement>(null)
  const selectedIndex = slots.indexOf(selected)
  const activeIndex =
    farms?.[selectedIndex] === 'unavailable'
      ? farms.findIndex((farm) => farm !== 'unavailable')
      : selectedIndex

  useEffect(() => {
    function refresh() {
      setFarms(loadSlots())
    }
    refresh()
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [])

  useEffect(() => {
    if (dialogOpen || activeIndex < 0) return

    function navigate(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return
      const list = buttons.current
      if (!list || (event.target !== document.body && !list.contains(event.target as Node)))
        return
      const rows = list.querySelectorAll('button')
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const direction = event.key === 'ArrowDown' ? 1 : -1
        for (let step = 1; step <= slots.length; step++) {
          const row = rows[(activeIndex + direction * step + slots.length) % slots.length]
          if (!row.disabled) {
            row.focus()
            break
          }
        }
      } else if (event.key === 'Enter' && event.target === document.body && !event.repeat) {
        event.preventDefault()
        rows[activeIndex].click()
      }
    }
    window.addEventListener('keydown', navigate)
    return () => window.removeEventListener('keydown', navigate)
  }, [activeIndex, dialogOpen])

  return (
    <section className="save-picker" aria-labelledby="slot-heading">
      <h1>
        <img className="wordmark" src="/menu/acreos.svg" alt="AcreOS" />
      </h1>
      <h2 className="pixel-label slot-heading" id="slot-heading">
        Select save slot
      </h2>
      <div className="slot-list" ref={buttons}>
        {slots.map((slot, index) => {
          const farm = farms?.[index]
          const active = activeIndex === index
          const unavailable = farm === 'unavailable'
          return (
            <div className="slot-row" key={slot} data-active={active}>
              <PixelButton
                className="slot"
                onFocus={() => setSelected(slot)}
                onPointerEnter={(event) => {
                  if (!unavailable && event.pointerType === 'mouse') {
                    if (buttons.current?.contains(document.activeElement))
                      event.currentTarget.focus()
                    setSelected(slot)
                  }
                }}
                disabled={!farms || unavailable}
                title={farm && !unavailable ? farm.name : undefined}
                onClick={() => {
                  if (farm === undefined || unavailable) return
                  setSelected(slot)
                  onSelect(slot, farm)
                }}
              >
                <img className="slot-art" src={`/menu/${slot}.svg`} alt="" />
                <span className="slot-info">
                  <span className="pixel-label">
                    {slotLabel(slot)}
                    {farm && !unavailable && (
                      <time dateTime={new Date(farm.lastPlayedAt).toISOString()}>
                        <span className="sr-only">Last played </span>
                        {new Date(farm.lastPlayedAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </time>
                    )}
                  </span>
                  <span className="slot-title">
                    {unavailable ? 'Unavailable' : (farm?.name ?? 'New Game')}
                  </span>
                </span>
                {!unavailable && (
                  <svg
                    width="24"
                    height="24"
                    viewBox="0 0 16 16"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path
                      d={
                        farm
                          ? 'M4 2H6V3H8V4H10V5H12V6H14V10H12V11H10V12H8V13H6V14H4Z'
                          : 'M7 1H9V7H15V9H9V15H7V9H1V7H7Z'
                      }
                    />
                  </svg>
                )}
              </PixelButton>
            </div>
          )
        })}
      </div>
      {farms?.includes('unavailable') && (
        <p role="alert">Couldn’t read a save. Check browser storage and reload.</p>
      )}
    </section>
  )
}
