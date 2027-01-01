import { PixelButton } from '@/components/ui/pixel-button'
import { money } from '@/game/farm'
import { slotLabel, type readMenuSaves, type Slot, type Farm } from '@/lib/saves'
import { ImportBackup } from './import-backup'

type SavePickerProps = {
  creating: boolean
  entries: ReturnType<typeof readMenuSaves>['entries']
  onSelect: (slot: Slot, farm: Farm | null) => void
  onImport: (backup: Farm) => void
}

export function SavePicker({ creating, entries, onSelect, onImport }: SavePickerProps) {
  return (
    <>
      <p className="pixel-label">{creating ? 'Choose an empty slot' : 'Choose a farm'}</p>
      {entries.map(({ slot, farm }) => {
        const unavailable = farm === 'unavailable'
        const occupied = farm !== null && !unavailable
        return (
          <PixelButton
            key={slot}
            className="slot"
            disabled={unavailable || (creating ? occupied : !occupied)}
            onClick={() => {
              if (!unavailable) onSelect(slot, farm)
            }}
          >
            <img className="slot-art" src={`/menu/${slot}.svg`} alt="" />
            <span className="slot-info">
              <span className="pixel-label">
                {slotLabel(slot)}
                {occupied && <span> · Day {farm.progress?.farm.day ?? 1}</span>}
                {occupied && farm.progress && <span> · {money(farm.progress.farm.balance)}</span>}
              </span>
              <span className="slot-title">
                {unavailable ? 'Unavailable' : (farm?.name ?? 'Empty slot')}
              </span>
            </span>
            {!unavailable && !farm && creating && <span aria-hidden="true">+</span>}
          </PixelButton>
        )
      })}
      <ImportBackup full={!entries.some(({ farm }) => farm === null)} onImport={onImport} />
    </>
  )
}
