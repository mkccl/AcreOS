import { PixelButton } from '@/components/ui/pixel-button'
import { money } from '@/game/farm'
import { offers } from '@/game/market'
import { recordedSeasons, seasonMastery, seasonNumber, seasonStars } from '@/game/seasons'
import { slotLabel, type readMenuSaves, type Slot, type Farm } from '@/lib/saves'
import { ImportBackup } from './import-backup'

type SavePickerProps = {
  creating: boolean
  cloud: boolean
  entries: ReturnType<typeof readMenuSaves>['entries']
  onSelect: (slot: Slot, farm: Farm | null) => void
  onImport: (backup: Farm) => void
}

export function SavePicker({ creating, cloud, entries, onSelect, onImport }: SavePickerProps) {
  return (
    <>
      <p className="pixel-label">
        {cloud ? 'Cloud' : 'Browser'} · {creating ? 'Choose an empty slot' : 'Choose a farm'}
      </p>
      {entries.map(({ slot, farm }) => {
        const unavailable = farm === 'unavailable'
        const occupied = farm !== null && !unavailable
        const game = occupied ? farm.progress?.farm : undefined
        const season = game ? seasonNumber(game) : 1
        const mastery = game ? seasonMastery(recordedSeasons(game, offers.length)) : undefined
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
                {season > 1 && <span> · S{season}</span>}
                {occupied && <span> · Day {game?.day ?? 1}</span>}
                {game && <span> · {money(game.balance)}</span>}
                {mastery && mastery.bestRuleCount > 0 && (
                  <span> · {seasonStars(mastery.bestRuleCount)}</span>
                )}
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
