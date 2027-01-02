import { SavePage } from '@/components/start-menu/save-page'
import { useEffect, useRef, useState } from 'react'

import { PixelButton } from '@/components/ui/pixel-button'
import { money } from '@/game/farm'
import { offers } from '@/game/market'
import { activeRules, formatRuleList, recordedSeasons, seasonNumber } from '@/game/seasons'
import { backupScripts, readBackup } from '@/lib/backups'
import type { Farm } from '@/lib/saves'

export const storageError =
  'Couldn’t save this farm. Check that browser storage is available and has space, then try again.'

export function downloadBackup(text: string, filename: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  // Some browsers start reading the file after the click returns.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export function ImportBackup({
  disabled,
  onImport,
}: {
  disabled: boolean
  onImport: (backup: Farm) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  const [error, setError] = useState<string | null>(null)

  // Ignore a file that finishes loading after the player leaves this panel.
  useEffect(
    () => () => {
      request.current++
    },
    [],
  )

  async function open(file: File) {
    const id = ++request.current
    setError(null)
    try {
      const backup = await readBackup(file)
      if (id === request.current) onImport(backup)
    } catch (e) {
      if (id === request.current) setError((e as Error).message)
    }
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        aria-label="Farm backup file"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) void open(file)
          // Let the player pick the same file again after fixing it.
          event.target.value = ''
        }}
      />
      <PixelButton disabled={disabled} onClick={() => input.current?.click()}>
        Import backup
      </PixelButton>
      {error && <p role="alert">{error}</p>}
    </>
  )
}

type RestoreDialogProps = {
  busy: boolean
  copyTo?: string
  backup: Farm
  onCancel: () => void
  onRestore: (keepSchedules: boolean) => void
  error: string | null
}

export function RestoreDialog({
  backup,
  busy,
  copyTo,
  onCancel,
  onRestore,
  error,
}: RestoreDialogProps) {
  const [keepSchedules, setKeepSchedules] = useState(false)
  const game = backup.progress?.farm
  const season = game ? seasonNumber(game) : 1
  const rules = game ? activeRules(game) : []
  const completedSeasons = game ? recordedSeasons(game, offers.length).length : 0
  const scripts = backupScripts(backup)
  const scheduled = scripts.filter((s) => s.fields.length || s.enabled)
  const routes = Object.values(game?.fleet ?? {}).filter((log) => log.morning !== undefined).length

  return (
    <SavePage heading="restore-title" back={onCancel} busy={busy} className="saveReview">
      <form
        className="game-panel"
        inert={busy}
        onSubmit={(event) => {
          event.preventDefault()
          onRestore(keepSchedules)
        }}
      >
        <h2 id="restore-title">
          {copyTo ? 'Copy' : 'Restore'} {backup.name}?
        </h2>
        {copyTo ? (
          <p>
            This will copy the farm and its scripts to <strong>{copyTo}</strong>.
          </p>
        ) : (
          <p>This adds a new farm. Your other farms stay unchanged.</p>
        )}
        <dl className="backup-summary">
          <div>
            <dt>Day</dt>
            <dd>{game?.day ?? 1}</dd>
          </div>
          {game && (
            <>
              <div>
                <dt>Balance</dt>
                <dd>{money(game.balance)}</dd>
              </div>
              <div>
                <dt>Fields</dt>
                <dd>{game.fields.length}</dd>
              </div>
              <div>
                <dt>Deliveries</dt>
                <dd>{game.deliveries}</dd>
              </div>
              {(season > 1 || completedSeasons > 0) && (
                <div>
                  <dt>Season</dt>
                  <dd>
                    Season {season}
                    {rules.length > 0 && ` · ${formatRuleList(rules)}`}
                    {completedSeasons > 0 &&
                      ` · ${completedSeasons} won`}
                  </dd>
                </div>
              )}
            </>
          )}
          <div>
            <dt>Last played</dt>
            <dd>{new Date(backup.lastPlayedAt).toLocaleDateString()}</dd>
          </div>
        </dl>

        {(scheduled.length > 0 || routes > 0) && (
          <fieldset>
            <legend>Morning schedule</legend>
            <p id="schedule-warning" className="schedule-warning">
              {scheduled.length} scheduled {scheduled.length === 1 ? 'script' : 'scripts'} and{' '}
              {routes} harvester {routes === 1 ? 'route' : 'routes'}. Plans can run machine scripts.
            </p>
            <label>
              <input
                type="radio"
                name="schedules"
                aria-describedby="schedule-warning"
                checked={!keepSchedules}
                onChange={() => setKeepSchedules(false)}
              />
              Turn schedules off. I’ll assign them later.
            </label>
            <label>
              <input
                type="radio"
                name="schedules"
                aria-describedby="schedule-warning"
                checked={keepSchedules}
                onChange={() => setKeepSchedules(true)}
              />
              Keep schedules on. I trust these routines.
            </label>
          </fieldset>
        )}

        {scripts.length > 0 && (
          <section className="backup-scripts" aria-labelledby="backup-scripts">
            <h3 id="backup-scripts">
              {copyTo ? 'Scripts in this farm' : 'Scripts in this backup'}
            </h3>
            <p>
              {copyTo
                ? 'Review these scripts before copying. Nothing runs during the copy.'
                : 'Only run code from people you trust. Nothing runs during import. Read each script here before you restore.'}
            </p>
            {scripts.map(({ title, language, code, fields, role, enabled }, index) => (
              <details key={index}>
                <summary>
                  {title}
                  <small>
                    {language}
                    {role === 'machine' && ' · Machine script'}
                    {role === 'field' && ' · Field plan'}
                    {role === 'farm' && (enabled ? ' · Scheduled farm plan' : ' · Farm plan')}
                    {fields.length > 0 && ` · Scheduled on ${fields.join(', ')}`}
                  </small>
                </summary>
                <pre tabIndex={0} aria-label={`Code for ${title}`}>
                  {code}
                </pre>
              </details>
            ))}
          </section>
        )}

        {error && <p role="alert">{error}</p>}
        <div className="panel-actions">
          <PixelButton type="button" onClick={onCancel}>
            Cancel
          </PixelButton>
          <PixelButton type="submit" tone="primary">
            {busy ? 'Saving…' : copyTo ? 'Copy farm' : 'Restore farm'}
          </PixelButton>
        </div>
      </form>
    </SavePage>
  )
}
