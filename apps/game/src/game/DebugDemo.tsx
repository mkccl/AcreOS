import { useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  RotateCcw,
  Terminal,
  Volume2,
  VolumeX,
  Wheat,
} from 'lucide-react'
import { FarmLoading } from '@/components/start-menu/farm-loading'
import { cn } from '@/lib/utils'
import {
  coachDemoProgress,
  debugPresets,
  harvestExample,
  harvestGoal,
  type DebugPresetId,
} from './coachDemo'
import { CoachPanel, CoachTools, Star } from './CoachPanel'
import { FieldMap } from './FieldMap'
import { FieldView } from './FieldView'
import { GameMenu } from './GameMenu'
import type { Language } from './language'
import { RunPreview } from './RunPreview'
import { RunBar, ScriptPane, runLabel, useRunKeys } from './ScriptPane'
import { Workspace } from './Workspace'
import { useCoach } from './useCoach'
import { useSimulation } from './useSimulation'
import './simulation.css'
import './operations.css'
import './farm-hud.css'
import './debugDemo.css'

export function DebugDemo() {
  const [round, setRound] = useState(0)
  const [presetId, setPresetId] = useState<DebugPresetId>('skipped')
  return (
    <Harvest
      key={round}
      presetId={presetId}
      setPresetId={setPresetId}
      restart={() => setRound((n) => n + 1)}
    />
  )
}

type Replaced = Partial<Record<Language, { before: string; after: string }>>

const titles = {
  preview: 'Script preview',
  map: 'Field map',
  restart: 'Restart the harvest?',
}

function Harvest({
  presetId,
  setPresetId,
  restart,
}: {
  presetId: DebugPresetId
  setPresetId: (id: DebugPresetId) => void
  restart: () => void
}) {
  const presetIndex = Math.max(
    0,
    debugPresets.findIndex((item) => item.id === presetId),
  )
  const preset = debugPresets[presetIndex]
  const nextPreset = debugPresets[(presetIndex + 1) % debugPresets.length]
  const [start] = useState(() => coachDemoProgress(presetId))
  const [ready, setReady] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [wide, setWide] = useState(false)
  const [reference, setReference] = useState(false)
  const [language, setLanguage] = useState<Language>('python')
  const [drafts, setDrafts] = useState<Record<Language, string>>(preset.starters)
  const code = drafts[language]
  const [error, setError] = useState('')
  const [lastRun, setLastRun] = useState<string>()
  const [applied, setApplied] = useState(false)
  // The draft a coach fix replaced, and the fix, for each language.
  const [replaced, setReplaced] = useState<Replaced>({})
  const original = replaced[language]?.before
  const [panel, show] = useState<keyof typeof titles | null>(null)
  const sim = useSimulation(start, ready, 'debug')
  const { field, farm, running, sound } = sim
  const count = farm.stock.wheat
  const done = count >= 6 && !running
  const attempted = farm !== start.farm || !!error || lastRun !== undefined
  const needsHelp = attempted && !done && !running
  const example =
    presetId === 'skipped' && needsHelp && !error && lastRun === code
      ? harvestExample(farm, language, code)
      : undefined
  const tutor = useCoach(sim, code, language, error, {
    checkOnMount: true,
    demo: true,
    example,
    goal: harvestGoal,
  })
  const log = useRef<HTMLDivElement>(null)
  const edited = applied || tutor.stale || (lastRun !== undefined && lastRun !== code)

  useEffect(() => {
    if (sim.sceneReady && mounted) setReady(true)
  }, [sim.sceneReady, mounted])
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [sim.logs, running, edited, tutor.answer])

  // A finished harvest needs no way back.
  useEffect(() => {
    if (done) setReplaced((all) => (all[language] ? { ...all, [language]: undefined } : all))
  }, [done, language])

  function close() {
    if (panel === 'preview' && sim.running) sim.stop(true)
    show(null)
  }

  function run(preview = false) {
    if (!ready || sim.mode === 'loading') return
    if (running) return sim.pause()
    tutor.clear()
    setError('')
    setReference(false)
    setApplied(false)
    if (preview) show('preview')
    else {
      setLastRun(undefined)
      sim.setLogs([])
    }
    sim.run(
      code,
      language,
      [],
      0,
      ({ after, steps }) => {
        setLastRun(code)
        const problem = steps.find((s) => s.error)
        if (problem) setError(problem.message)
        if (after.stock.wheat >= 6 && count < 6) sound.play('achievement')
        sim.changeView('rows')
        setWide(false)
      },
      (message) => {
        setError(message)
        setWide(false)
      },
      preview,
    )
  }

  function change(value: string) {
    tutor.cancel()
    setDrafts((all) => ({ ...all, [language]: value }))
  }

  function applyFix(script: string) {
    const earlier = replaced[language]
    // Fixing an untouched fix keeps the draft from before the first one.
    const before = earlier?.after === code ? earlier.before : code
    setReplaced({
      ...replaced,
      [language]: before === script ? undefined : { before, after: script },
    })
    change(script)
    tutor.clear()
    setReference(false)
    setApplied(true)
    setWide(false)
  }

  function restoreScript(script: string) {
    change(script)
    tutor.clear()
    sim.setLine(0)
    setReplaced({ ...replaced, [language]: undefined })
    setReference(false)
    setApplied(false)
  }

  function switchLanguage(target: Language) {
    if (target === language) return
    tutor.clear()
    setError('')
    setApplied(false)
    sim.setLine(0)
    sim.setLogs([])
    sim.clearReport()
    setLastRun(undefined)
    sim.commit(start.farm)
    sim.changeView('rows')
    setLanguage(target)
  }

  function switchPreset(target: DebugPresetId) {
    if (target === presetId || running) return
    const chosen = debugPresets.find((item) => item.id === target) ?? debugPresets[0]
    tutor.clear()
    setError('')
    setApplied(false)
    setReference(false)
    sim.setLine(0)
    sim.setLogs([])
    sim.clearReport()
    setLastRun(undefined)
    sim.commit(start.farm)
    sim.changeView('rows')
    setDrafts(chosen.starters)
    setReplaced({})
    setPresetId(chosen.id)
  }

  function help() {
    if (needsHelp && !applied) void tutor.open(false, example)
    else tutor.show()
  }

  useRunKeys(
    !ready || !!panel || tutor.visible,
    () => run(),
    () => setWide(false),
  )
  const inspect = needsHelp && !edited && lastRun !== undefined
  const helpLabel =
    tutor.answer && !tutor.stale
      ? 'Resume lesson'
      : example
        ? 'See Gemini example'
        : 'Inspect my run'
  // Live diagnosis leads until it succeeds, is declined or fails for this run.
  const diagnosed = tutor.answer?.label === 'Gemini' && !tutor.stale
  const live = tutor.available && !tutor.declined && !diagnosed
  const diagnose = () => void tutor.open(true, example)
  const next = done ? () => show('restart') : inspect ? (live ? diagnose : help) : () => run()
  const nextLabel = done
    ? 'Play again'
    : inspect
      ? live
        ? 'Diagnose with Gemini'
        : helpLabel
      : 'Run script'
  const muteLabel = ready && sound.muted ? 'Unmute game' : 'Mute game'

  return (
    <>
      {!ready && (
        <FarmLoading slot="sprout" name="Debug the harvest" status="Preparing six wheat rows…" />
      )}
      <main className={cn('app farmHud debugDemo', wide && 'wide')} inert={!ready}>
        <FieldView
          sim={sim}
          wide={wide}
          setWide={setWide}
          choose={sim.choose}
          run={() => run()}
          action={runLabel(sim.mode)}
          open={() => show('map')}
          coachRows={tutor.rows}
          next={next}
          nextLabel={nextLabel}
          status={
            <header className="farmStatus">
              <Link to="/" className="glass leaveDemo">
                <ArrowLeft size={16} /> Exit demo
              </Link>
              <img src="/menu/acreos.svg" alt="AcreOS" className="demoBrand" />
              <button
                className="glass replay"
                onClick={() => show('restart')}
                disabled={running}
                aria-label="Restart demo"
              >
                <RotateCcw size={16} /> Restart
              </button>
              <button
                className="glass guide"
                aria-label={muteLabel}
                onClick={() => sound.toggle('muted')}
              >
                {ready && sound.muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
            </header>
          }
          mission={
            <div className="wheatGoal">
              <h1 className="eyebrow">
                <Wheat size={17} />
                {done ? 'Harvest complete' : 'Harvest the wheat'}
              </h1>
              <div className="progress">
                <span className="meter">
                  <span style={{ width: Math.min(100, (100 * count) / 6) + '%' }} />
                </span>
                <span>{count}/6 crates</span>
              </div>
              <div className="presetBar" role="group" aria-label="Bug scenario">
                {debugPresets.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="presetPill"
                    aria-pressed={item.id === presetId}
                    disabled={running}
                    title={item.summary}
                    onClick={() => switchPreset(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          }
        />
        <Workspace>
          <ScriptPane
            run={() => run()}
            preview={() => run(true)}
            sim={sim}
            code={code}
            language={language}
            change={change}
            coachLine={tutor.line}
            onReady={() => setMounted(true)}
            reference={reference}
            setReference={setReference}
            switchLanguage={switchLanguage}
          />
          <RunBar
            sim={sim}
            run={() => run()}
            preview={() => run(true)}
            previewing={panel === 'preview'}
          />
          <div className="bottom">
            <nav className="tabs consoleTabs">
              <span className="consoleLabel">
                <Terminal /> Console
              </span>
              <CoachTools tutor={tutor} disabled={running} onOpen={help} />
            </nav>
            <div className="logs" ref={log} role="log">
              {sim.logs.map(({ text, tone }, i) => (
                <div key={i} className={tone}>
                  {text}
                </div>
              ))}
              {!running && (
                <>
                  {done ? (
                    <>
                      <div className="success">
                        <Check size={16} /> Six crates in storage
                      </div>
                      <button
                        type="button"
                        className="link"
                        onClick={() => switchPreset(nextPreset.id)}
                      >
                        Try next bug: {nextPreset.label} <ArrowRight />
                      </button>
                      <Link to="/practice" className="link">
                        Try coding practice <ArrowRight />
                      </Link>
                    </>
                  ) : edited ? (
                    <div className="success">Run your edit on the same field to test it.</div>
                  ) : needsHelp ? (
                    <>
                      {example && <div>Three rows are still ripe. Can you spot the pattern?</div>}
                      {!example && !error && lastRun === preset.starters[language] && (
                        <div>{preset.summary}</div>
                      )}
                      {live && (
                        <button className="link" aria-haspopup="dialog" onClick={diagnose}>
                          <Star /> Diagnose with Gemini <ArrowRight />
                        </button>
                      )}
                      <button
                        className={live ? 'link secondary' : 'link'}
                        aria-haspopup="dialog"
                        onClick={help}
                      >
                        {live ? (
                          helpLabel
                        ) : (
                          <>
                            <Star /> {helpLabel} <ArrowRight />
                          </>
                        )}
                      </button>
                      {tutor.available && !live && !diagnosed && (
                        <button
                          className="link secondary"
                          aria-haspopup="dialog"
                          onClick={diagnose}
                        >
                          Diagnose with Gemini
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="success">The bakery needs six crates of wheat.</div>
                      <div>
                        {presetId === 'skipped'
                          ? 'Run the script and watch which rows the combine visits.'
                          : preset.summary}
                      </div>
                      <div className="sub">
                        {tutor.guestOffered
                          ? 'Live Gemini diagnosis · No sign-in needed'
                          : tutor.available
                            ? 'Live Gemini diagnosis'
                            : presetId === 'skipped'
                              ? 'Saved Gemini example · No sign-in needed'
                              : 'Local hint · Live Gemini is off'}
                      </div>
                    </>
                  )}
                  {!done && original !== undefined && original !== code && (
                    <button type="button" className="link" onClick={() => restoreScript(original)}>
                      <RotateCcw /> Restore previous script
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </Workspace>
        {panel && (
          <GameMenu title={titles[panel]} back={close}>
            {panel === 'map' && <FieldMap farm={farm} field={field} busy={running} />}
            {panel === 'restart' && (
              <>
                <p>This resets both drafts and the field. Your saved farms stay untouched.</p>
                <button className="primary" onClick={restart}>
                  Restart demo
                </button>
              </>
            )}
            {panel === 'preview' && (
              <RunPreview
                farm={farm}
                fieldId={0}
                clips={sim.preview}
                error={error}
                mornings={0}
                close={close}
                play={(single) => {
                  show(null)
                  sim.setLogs([])
                  if (single) sim.step()
                  else sim.pause()
                }}
              />
            )}
          </GameMenu>
        )}
      </main>
      <CoachPanel tutor={tutor} apply={applyFix}>
        {done ? (
          <>
            <h3>Six crates in storage</h3>
            <p>
              Every row is harvested. Switch to {language === 'python' ? 'TypeScript' : 'Python'} to{' '}
              {presetId === 'skipped'
                ? 'find a different cause for the same bug, or try the next bug scenario.'
                : `fix the same bug in the other language, or try ${nextPreset.label} next.`}
            </p>
            <button type="button" className="coachLink" onClick={() => switchPreset(nextPreset.id)}>
              Try {nextPreset.label} <ArrowRight size={16} />
            </button>
          </>
        ) : applied ? (
          <>
            <h3>Test the fix</h3>
            <p>Check the change in your editor. Run it on the same field to finish the harvest.</p>
          </>
        ) : (
          <>
            <h3>Can you spot the bug?</h3>
            <p>
              {presetId === 'skipped'
                ? 'The bakery needs six crates of wheat. Run the script and watch which rows the combine visits.'
                : preset.summary}
            </p>
            <p>
              {presetId === 'skipped'
                ? 'After the run, open the coach to compare the field with your loop and try a prediction.'
                : 'Run the script, then open the coach to diagnose the run with Gemini and test a fix.'}
            </p>
          </>
        )}
      </CoachPanel>
    </>
  )
}
