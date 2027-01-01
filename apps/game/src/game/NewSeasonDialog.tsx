import { useEffect, useState } from 'react'
import { Award, Check, Download, Flame, Sprout, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { FarmStore } from '@/lib/farmStore'
import {
  MAX_FARM_NAME,
  createNewSeasonSave,
  readMenuSaves,
  slotLabel,
  type Farm as Save,
  type Progress,
  type Slot,
} from '@/lib/saves'
import { offers } from './market'
import {
  normalizeRules,
  recordedSeasons,
  seasonMastery,
  seasonNumber,
  seasonRuleIds,
  seasonRuleInfo,
  seasonStars,
  type SeasonRule,
} from './seasons'
import { MAX_SEED, parseSeed, randomSeed } from './seeds'

type Props = {
  slot: Slot
  store: FarmStore
  save: Save
  progress: Progress
  busy: boolean
  onCancel: () => void
  onBackup: () => Promise<boolean>
  onStart: (targetSlot: Slot, nextSave: Save) => Promise<void>
}

export function NewSeasonDialog({
  slot,
  store,
  save,
  progress,
  busy,
  onCancel,
  onBackup,
  onStart,
}: Props) {
  const farm = progress.farm
  const history = recordedSeasons(farm, offers.length)
  const mastery = seasonMastery(history)
  const nextSeason = seasonNumber(farm) + 1

  const [menuSaves, setMenuSaves] = useState(() => readMenuSaves(store.read))
  useEffect(() => {
    if (store.player) return
    const refresh = () => setMenuSaves(readMenuSaves(store.read))
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [store])

  const emptySlots = menuSaves.entries.filter((e) => e.farm === null).map((e) => e.slot)

  const [rules, setRules] = useState<SeasonRule[]>(() => {
    const unmastered = seasonRuleIds.find((id) => !mastery.clearedRules.includes(id))
    return unmastered ? [unmastered] : [...seasonRuleIds]
  })
  const [target, setTarget] = useState<Slot>(() => emptySlots[0] ?? slot)
  const [name, setName] = useState(save.name)
  const [seedText, setSeedText] = useState(farm.seed ?? '')
  const [confirming, setConfirming] = useState(false)
  const [backedUp, setBackedUp] = useState(false)
  const [error, setError] = useState('')

  const effectiveTarget = target === slot || emptySlots.includes(target) ? target : undefined
  const replacing = effectiveTarget === slot
  const trimmedSeed = seedText.trim()
  const resolvedSeed = trimmedSeed ? parseSeed(trimmedSeed) : undefined
  const seedValid = !trimmedSeed || !!resolvedSeed
  const nameValid = !!name.trim() && name.trim().length <= MAX_FARM_NAME
  const orderedRules = normalizeRules(rules)
  const canSubmit =
    !busy && orderedRules.length > 0 && !!effectiveTarget && nameValid && seedValid

  const newRulesCount = orderedRules.filter((r) => !mastery.clearedRules.includes(r)).length
  const beatsRecord = orderedRules.length > mastery.bestRuleCount
  const isMasterAttempt = orderedRules.length === seasonRuleIds.length

  function toggleRule(id: SeasonRule) {
    setError('')
    setRules((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    )
  }

  async function triggerBackup() {
    setError('')
    if (await onBackup()) setBackedUp(true)
  }

  async function launch() {
    if (!effectiveTarget || !canSubmit) return
    setError('')
    try {
      const nextSave = createNewSeasonSave(save, progress, {
        name: name.trim(),
        rules: orderedRules,
        seed: resolvedSeed,
        preserveCreatedAt: replacing,
      })
      await onStart(effectiveTarget, nextSave)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  if (confirming && replacing) {
    return (
      <section className="seasonSetup" role="alertdialog" aria-labelledby="confirm-season-replace">
        <div className="seasonWarn">
          <TriangleAlert size={18} aria-hidden="true" />
          <div>
            <h3 id="confirm-season-replace">
              Replace {save.name} in {slotLabel(slot)}?
            </h3>
            <p>
              This replaces your finished Day {farm.day} farm ({offers.length} buyers supplied) in{' '}
              {slotLabel(slot)} with Season {nextSeason}.
            </p>
          </div>
        </div>

        <div className="seasonCarry">
          <p>
            <b>Carries over:</b> all saved scripts (unscheduled), editor drafts, the Script workspace if owned, and your season
            record ({history.length} completed {history.length === 1 ? 'season' : 'seasons'}).
          </p>
          <p>
            <b>Resets to Day 1:</b> $1,250 cash, North Field (6 rows), A84 tractor, upgrades,
            plants, storage, farm memory, and buyers.
          </p>
          <p>
            <b>Active rules ({orderedRules.length}):</b>{' '}
            {orderedRules.map((id) => seasonRuleInfo[id].name).join(', ')}.
          </p>
        </div>

        <div className="actions">
          <button type="button" className="smallButton" onClick={triggerBackup}>
            <Download size={15} />
            {backedUp ? 'Backup downloaded' : 'Download backup first'}
          </button>
          {backedUp && (
            <small className="orderNeed">
              Backup saved. You can restore your finished farm later via Load Game → Import backup.
            </small>
          )}
        </div>

        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
        )}

        <div className="actions">
          <button type="button" className="smallButton" onClick={() => setConfirming(false)}>
            Back
          </button>
          <Button className="primary" disabled={!canSubmit} onClick={launch}>
            Replace {slotLabel(slot)} &amp; start Season {nextSeason}
          </Button>
        </div>
      </section>
    )
  }

  return (
    <section className="seasonSetup">
      <p>
        Replay the 19-buyer campaign from Day 1 under harder rules. Your scripts carry over so you
        can refine them for the new constraints.
      </p>

      <div className="seasonCarry">
        <p>
          <b>Carries over:</b> saved scripts (unscheduled), editor drafts, the Script workspace if owned, and completed season
          history.
        </p>
        <p>
          <b>Resets:</b> Day 1, $1,250, North Field (6 rows), A84 tractor, upgrades, plants,
          storage, farm memory, and buyers.
        </p>
      </div>

      <fieldset className="seasonRulePicker">
        <legend>Choose rule changes</legend>
        {seasonRuleIds.map((id) => {
          const info = seasonRuleInfo[id]
          const checked = rules.includes(id)
          const cleared = mastery.clearedRules.includes(id)
          return (
            <label key={id} className="seasonRuleOption" data-checked={checked}>
              <input type="checkbox" checked={checked} onChange={() => toggleRule(id)} />
              <span>
                <span className="seasonRuleHead">
                  <b>{info.name}</b>
                  <span className="seasonTag">{info.short}</span>
                  {cleared && (
                    <span className="seasonCleared">
                      <Check size={12} aria-hidden="true" /> Cleared
                    </span>
                  )}
                </span>
                <small>{info.effect}</small>
              </span>
            </label>
          )
        })}
      </fieldset>

      <div className="seasonDifficulty" aria-live="polite">
        {orderedRules.length === 0 ? (
          <span className="warning">Choose at least one rule change to start Season {nextSeason}.</span>
        ) : (
          <>
            <span>
              {isMasterAttempt ? <Award size={15} aria-hidden="true" /> : <Flame size={15} aria-hidden="true" />}
              <b>
                {orderedRules.length} of {seasonRuleIds.length} rules ·{' '}
                {seasonStars(orderedRules.length)}
                {isMasterAttempt && ' Master Season'}
              </b>
            </span>
            <small>
              {beatsRecord
                ? `Beats your current best (${mastery.bestRuleCount} ${mastery.bestRuleCount === 1 ? 'rule' : 'rules'}).`
                : newRulesCount > 0
                  ? `Includes ${newRulesCount} ${newRulesCount === 1 ? 'rule' : 'rules'} you haven’t cleared yet.`
                  : 'All selected rules already cleared. Combine more rules to raise your best.'}
            </small>
          </>
        )}
      </div>

      <fieldset className="seasonSlotPicker">
        <legend>Where to save Season {nextSeason}</legend>
        {emptySlots.map((id) => (
          <label key={id} className="seasonSlotOption">
            <input
              type="radio"
              name="season-slot"
              checked={effectiveTarget === id}
              onChange={() => {
                setError('')
                setTarget(id)
              }}
            />
            <span>
              <b>{slotLabel(id)} (Empty)</b>
              <small>Keeps your finished farm untouched in {slotLabel(slot)}.</small>
            </span>
          </label>
        ))}
        <label className="seasonSlotOption">
          <input
            type="radio"
            name="season-slot"
            checked={effectiveTarget === slot}
            onChange={() => {
              setError('')
              setTarget(slot)
            }}
          />
          <span>
            <b>Replace {slotLabel(slot)} (this farm)</b>
            <small>
              {emptySlots.length === 0
                ? 'All 3 slots are full. Replacing asks for confirmation and lets you download a backup first.'
                : 'Replaces your finished farm after confirmation. Download a backup first to keep it.'}
            </small>
          </span>
        </label>
        {!effectiveTarget && (
          <p className="warning" role="alert">
            That empty slot was used in another tab. Choose another slot below.
          </p>
        )}
      </fieldset>

      <div className="seasonMetaFields">
        <label>
          Farm name
          <input
            type="text"
            value={name}
            maxLength={MAX_FARM_NAME}
            onChange={(e) => {
              setError('')
              setName(e.target.value)
            }}
          />
        </label>
        <div className="seasonSeedRow">
          <label htmlFor="new-season-seed">Farm seed</label>
          <div className="actions">
            <input
              id="new-season-seed"
              type="text"
              value={seedText}
              placeholder="Original (unseeded)"
              autoCapitalize="characters"
              spellCheck={false}
              onChange={(e) => {
                setError('')
                setSeedText(e.target.value)
              }}
            />
            <button
              type="button"
              className="smallButton"
              onClick={() => {
                setError('')
                setSeedText(randomSeed())
              }}
            >
              <Sprout size={14} /> New seed
            </button>
          </div>
          {!seedValid && (
            <small className="warning">
              Use up to {MAX_SEED} letters A to Z, numbers or hyphens, or leave blank.
            </small>
          )}
        </div>
      </div>

      {replacing && (
        <div className="actions">
          <button type="button" className="smallButton" onClick={triggerBackup}>
            <Download size={15} />
            {backedUp ? 'Backup downloaded' : 'Download backup of finished farm'}
          </button>
        </div>
      )}

      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}

      <div className="actions">
        <button type="button" className="smallButton" onClick={onCancel}>
          Cancel
        </button>
        {replacing ? (
          <Button className="primary" disabled={!canSubmit} onClick={() => setConfirming(true)}>
            Review &amp; replace {slotLabel(slot)}
          </Button>
        ) : (
          <Button className="primary" disabled={!canSubmit} onClick={launch}>
            Start Season {nextSeason} in {effectiveTarget ? slotLabel(effectiveTarget) : ''}
          </Button>
        )}
      </div>
    </section>
  )
}
