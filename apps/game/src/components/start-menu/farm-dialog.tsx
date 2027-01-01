import { useEffect, useRef, useState } from 'react'

import { PixelButton } from '@/components/ui/pixel-button'
import { DEFAULT_EVENTS } from '@/game/events'
import { MAX_SEED, parseSeed, randomSeed } from '@/game/seeds'
import { levels, type TutorialLevel } from '@/game/tutorial/levels'
import { useCopy } from '@/lib/useCopy'
import { MAX_FARM_NAME, slotLabel, type Farm, type Slot } from '@/lib/saves'
import './farm-dialog.css'

const levelHelp: Record<TutorialLevel, string> = {
  beginner: 'No code required. Learn every step from scratch.',
  intermediate: 'Know the basics? Take a shorter walkthrough.',
  expert: 'Code often? Get a quick reference.',
}

export type FarmAction =
  | { kind: 'create'; slot: Slot; farm: null }
  | { kind: 'rename' | 'delete'; slot: Slot; farm: Farm }

type DialogProps = {
  action: FarmAction
  busy: boolean
  onCancel: () => void
  onConfirm: (name: string, seed: string, events?: number, level?: TutorialLevel) => void
  error: string | null
}

export function FarmDialog({ action, busy, onCancel, onConfirm, error }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState(action.farm?.name ?? '')
  const [events, setEvents] = useState(true)
  const [level, setLevel] = useState<TutorialLevel>('beginner')
  const [seedText, setSeedText] = useState(randomSeed)
  const seed = parseSeed(seedText)
  const [copyLabel, copy] = useCopy(seed, 'Copy')
  const deleting = action.kind === 'delete'
  const creating = action.kind === 'create'
  const ready = deleting || (!!name.trim() && (!creating || !!seed))

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  return (
    <dialog
      ref={dialog}
      className={creating ? 'farm-dialog new-farm-dialog' : 'farm-dialog'}
      aria-labelledby="dialog-title"
      onCancel={(e) => (busy ? e.preventDefault() : onCancel())}
    >
      <form
        className="game-panel"
        inert={busy}
        onSubmit={(event) => {
          event.preventDefault()
          if (ready) {
            onConfirm(
              name.trim(),
              seed,
              events ? DEFAULT_EVENTS : undefined,
              creating ? level : undefined,
            )
          }
        }}
      >
        <span className="pixel-label">{slotLabel(action.slot)}</span>
        <h2 id="dialog-title">
          {deleting ? 'Delete save?' : creating ? 'New Game' : 'Rename farm'}
        </h2>
        {deleting ? (
          <p>
            All progress on <strong>{action.farm.name}</strong> will be permanently deleted.
          </p>
        ) : (
          <label>
            Farm name
            <input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Meadow Farm"
              required
              maxLength={MAX_FARM_NAME}
              autoComplete="off"
            />
          </label>
        )}
        {creating && (
          <fieldset className="level-picker" aria-describedby="level-help">
            <legend>Coding experience</legend>
            <div className="level-options">
              {(Object.keys(levels) as TutorialLevel[]).map((key) => (
                <label key={key} className="level-option">
                  <input
                    type="radio"
                    name="tutorial-level"
                    value={key}
                    checked={level === key}
                    onChange={() => setLevel(key)}
                    aria-labelledby={`level-${key}`}
                    aria-describedby={`level-${key}-help`}
                  />
                  <strong id={`level-${key}`}>{levels[key]}</strong>
                  <span id={`level-${key}-help`}>{levelHelp[key]}</span>
                </label>
              ))}
            </div>
            <p id="level-help">Every tutorial covers the tractor, tiles and shop.</p>
          </fieldset>
        )}
        {creating && (
          <div className="seed-picker">
            <label htmlFor="farm-seed">Farm seed</label>
            <input
              id="farm-seed"
              value={seedText}
              onChange={(event) => setSeedText(event.target.value)}
              aria-describedby="seed-help"
              aria-invalid={!seed}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
            />
            <div className="panel-actions">
              <PixelButton type="button" onClick={() => setSeedText(randomSeed())}>
                New seed
              </PixelButton>
              <PixelButton type="button" disabled={!seed} onClick={copy}>
                <span aria-live="polite">{copyLabel}</span>
              </PixelButton>
            </div>
            <p id="seed-help">
              {seed
                ? 'Sets the rain, soil, prices, orders and events. The same seed always grows the same farm.'
                : `Use 1 to ${MAX_SEED} letters A to Z, numbers or hyphens.`}
            </p>
            <label className="event-choice">
              <input
                type="checkbox"
                checked={events}
                onChange={(event) => setEvents(event.target.checked)}
                aria-describedby="event-help"
              />
              Farm events
            </label>
            <p id="event-help">
              Frost, gales and rush orders after your third buyer. Each is announced days ahead.
            </p>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="panel-actions">
          <PixelButton type="button" onClick={onCancel}>
            Cancel
          </PixelButton>
          <PixelButton
            type="submit"
            tone={deleting ? 'danger' : 'primary'}
            disabled={!ready}
          >
            {busy ? 'Saving…' : deleting ? 'Delete' : creating ? 'Start Game' : 'Save name'}
          </PixelButton>
        </div>
      </form>
    </dialog>
  )
}
