import { PixelButton } from '@/components/ui/pixel-button'
import { money } from '@/game/farm'
import { offers } from '@/game/market'
import { recordedSeasons, seasonMastery, seasonNumber, seasonStars } from '@/game/seasons'
import { slotArt, slotLabel, type readMenuSaves, type Slot, type Farm } from '@/lib/saves'
import { ImportBackup } from './import-backup'

type SavePickerProps = {
  cloud: boolean
  entries: ReturnType<typeof readMenuSaves>['entries']
  blocked: boolean
  onSelect: (slot: Slot, farm: Farm) => void
  onImport: (backup: Farm) => void
}

export function SavePicker({ cloud, entries, blocked, onSelect, onImport }: SavePickerProps) {
  return (
    <>
      <p className="pixel-label">
        {cloud ? 'Cloud' : 'Browser'} ·{' '}
        {entries.length > 1 ? `${entries.length} farms` : 'Choose a farm'}
      </p>
      {blocked ? (
        <p role="alert">Browser storage is unavailable. Check your browser storage settings.</p>
      ) : (
        entries.length === 0 && <p>No saved farms yet. Choose New Game to start one.</p>
      )}
      {entries.length > 0 && (
        <div className="save-list">
          {entries.map(({ slot, farm }) => {
            const unavailable = farm === 'unavailable'
            const game = unavailable ? undefined : farm.progress?.farm
            const season = game ? seasonNumber(game) : 1
            const mastery = game ? seasonMastery(recordedSeasons(game, offers.length)) : undefined
            return (
              <PixelButton
                key={slot}
                className="slot"
                disabled={unavailable}
                onClick={() => {
                  if (!unavailable) onSelect(slot, farm)
                }}
              >
                <img className="slot-art" src={slotArt(slot)} alt="" />
                <span className="slot-info">
                  <span className="pixel-label">
                    {slotLabel(slot)}
                    {season > 1 && <span> · S{season}</span>}
                    {!unavailable && <span> · Day {game?.day ?? 1}</span>}
                    {game && <span> · {money(game.balance)}</span>}
                    {mastery && mastery.bestRuleCount > 0 && (
                      <span> · {seasonStars(mastery.bestRuleCount)}</span>
                    )}
                  </span>
                  <span className="slot-title">{unavailable ? 'Unavailable' : farm.name}</span>
                </span>
              </PixelButton>
            )
          })}
        </div>
      )}
      <ImportBackup disabled={blocked} onImport={onImport} />
    </>
  )
}
