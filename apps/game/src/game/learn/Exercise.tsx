import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  BookOpen,
  ClipboardCheck,
  LifeBuoy,
  RotateCcw,
  Terminal,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { FarmLoading } from '@/components/start-menu/farm-loading'
import { cn } from '@/lib/utils'
import { FieldMap } from '../FieldMap'
import { FieldView } from '../FieldView'
import { GameMenu } from '../GameMenu'
import type { Language } from '../language'
import { createPlanner } from '../playback'
import { RunPreview } from '../RunPreview'
import { RunBar, ScriptPane, runLabel, useRunKeys } from '../ScriptPane'
import { useSimulation, type RunResult } from '../useSimulation'
import { Workspace } from '../Workspace'
import { getHelp } from './adapt'
import { HelpLadder } from './HelpLadder'
import { Ask, FieldStrip, Inline, SourceTag } from './parts'
import { ResultPanel, type Checking } from './ResultPanel'
import { finishedRecord, note, type Work } from './session'
import { buildExercise, conceptInfo } from './templates'
import {
  limits,
  type HelpLevel,
  type LearningRecord,
  type LearnService,
  type RunOutcome,
} from './types'
import type { Gemini } from './useGemini'
import { evidenceOf, grade } from './verify'
import '../operations.css'
import '../farm-hud.css'

const titles = { preview: 'Script preview', map: 'Field map' }
type Tab = 'task' | 'console' | 'help' | 'result'

type Props = {
  work: Work
  /** Position in the course, or undefined in the demo. */
  number?: number
  gemini: Gemini
  storageWarning: boolean
  persist: (work: Work) => void
  /** Saves the result. Called once per exercise. */
  record: (record: LearningRecord) => void
  /** The learner moves on after the result was saved. */
  onContinue: () => void
  onLanguage: (language: Language) => void
  back: () => void
  backLabel: string
}

/** Counts only the time the page is visible. */
function useActiveSeconds(initial: number) {
  const clock = useRef({ total: initial, since: 0 })
  const read = useCallback(() => {
    const { total, since } = clock.current
    return total + (since ? (performance.now() - since) / 1000 : 0)
  }, [])
  useEffect(() => {
    const toggle = () => {
      clock.current = { total: read(), since: document.hidden ? 0 : performance.now() }
    }
    toggle()
    document.addEventListener('visibilitychange', toggle)
    return () => document.removeEventListener('visibilitychange', toggle)
  }, [read])
  return read
}

export function LearnExercise({
  work: initial,
  number,
  gemini,
  storageWarning,
  persist,
  record,
  onContinue,
  onLanguage,
  back,
  backLabel,
}: Props) {
  const demo = number === undefined
  // Saving the result makes the history longer, but this stays the same exercise.
  const [position] = useState(number)
  const exercise = useMemo(
    () => buildExercise(initial.assignment.spec),
    [initial.assignment.spec],
  )
  const [work, setWork] = useState(initial)
  const current = useRef(work)
  const recorded = useRef(false)
  const [saved, setSaved] = useState(false)
  const elapsed = useActiveSeconds(initial.seconds)
  const { assignment, language, advice } = work
  const code = work.drafts[language]

  const [setup] = useState(() => ({
    farm: exercise.start(),
    code,
    language,
    speed: 5,
    follow: false,
  }))
  const [ready, setReady] = useState(false)
  const [editorReady, setEditorReady] = useState(false)
  const sim = useSimulation(setup, ready, 'practice')
  const [reference, setReference] = useState(false)
  const [wide, setWide] = useState(false)
  const [tab, setTab] = useState<Tab>('task')
  const [outcome, setOutcome] = useState<RunOutcome>()
  const [checking, setChecking] = useState<Checking>()
  const [panel, show] = useState<keyof typeof titles | null>(null)
  const [asking, setAsking] = useState<'restore' | 'skip' | null>(null)
  const [helping, setHelping] = useState<'gemini' | 'builtin'>()
  const [helpError, setHelpError] = useState('')
  const log = useRef<HTMLDivElement>(null)
  const bottom = useRef<HTMLDivElement>(null)
  // One simulator job at a time each for hidden fields and for help.
  const check = useRef<ReturnType<typeof createPlanner>>(undefined)
  const help = useRef<{ planner: ReturnType<typeof createPlanner>; abort: AbortController }>(
    undefined,
  )
  const { farm, field, running, mode, sound, changeView } = sim
  const stale = !!advice && advice.about !== code
  const showPlace = !!advice && advice.shown >= 2 && !stale && !running
  const coachRows = showPlace && advice.rows.length ? advice.rows : undefined
  const verdict = checking?.grade?.verdict
  const done = saved && !running
  // Help or a skip now would change the result of a script that is already submitted.
  const grading = !!checking && !checking.grade && !checking.error
  const progress = (outcome ?? exercise.check(farm)).progress

  function update(patch: Partial<Work>) {
    current.current = { ...current.current, ...patch, seconds: elapsed() }
    setWork(current.current)
    if (!recorded.current) persist(current.current)
  }

  const cancelHelp = useCallback(() => {
    help.current?.abort.abort()
    help.current?.planner.dispose()
    help.current = undefined
    setHelping(undefined)
  }, [])
  const cancelCheck = useCallback(() => {
    check.current?.dispose()
    check.current = undefined
  }, [])
  const keep = useRef(persist)
  keep.current = persist
  useEffect(() => {
    const save = () => {
      if (!recorded.current) keep.current({ ...current.current, seconds: elapsed() })
    }
    window.addEventListener('pagehide', save)
    return () => {
      window.removeEventListener('pagehide', save)
      save()
      help.current?.abort.abort()
      help.current?.planner.dispose()
      help.current = undefined
      cancelCheck()
    }
  }, [cancelCheck, elapsed])

  useEffect(() => {
    if (editorReady && sim.sceneReady) setReady(true)
  }, [editorReady, sim.sceneReady])
  useEffect(() => {
    if (ready) changeView('rows')
  }, [ready, changeView])
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [sim.logs, outcome, tab])
  useEffect(() => {
    if (checking?.grade) bottom.current?.scrollIntoView({ block: 'nearest' })
  }, [checking?.grade])
  useRunKeys(
    !ready || !!panel || !!asking,
    () => run(),
    () => setWide(false),
  )

  function open(next: Tab) {
    setWide(false)
    setTab(next)
    requestAnimationFrame(() => bottom.current?.scrollIntoView({ block: 'nearest' }))
  }

  function finish(result: 'solved' | 'shortcut' | 'skipped', script: string, evidence = '') {
    if (recorded.current) return
    recorded.current = true
    const { drafts, language } = current.current
    record(
      finishedRecord(
        { ...current.current, seconds: elapsed(), drafts: { ...drafts, [language]: script } },
        result,
        evidence,
      ),
    )
    setSaved(true)
  }

  function failed(script: string, summary: string) {
    const { attempts } = current.current
    update({ attempts: [...attempts, note(script, summary)].slice(-limits.attempts) })
  }

  async function checkHidden(script: string, visible: RunOutcome) {
    cancelCheck()
    const planner = createPlanner()
    check.current = planner
    const live = () => check.current === planner
    setChecking({ started: 0, error: '' })
    setTab('result')
    let started = 0
    try {
      const result = await grade(
        exercise,
        script,
        current.current.language,
        async (request) => {
          started++
          if (live()) setChecking({ started, error: '' })
          // Long enough to see which field is running.
          await new Promise((resolve) => setTimeout(resolve, 350))
          if (!live()) throw Error('Cancelled')
          return planner.plan(request)
        },
        visible,
      )
      if (!live()) return
      setChecking({ started, grade: result, error: '' })
      if (result.verdict === 'solved') {
        sound.play('achievement')
        finish('solved', script)
      } else if (!recorded.current) failed(script, evidenceOf(result))
    } catch (e) {
      if (live()) setChecking({ started, error: (e as Error).message })
    } finally {
      planner.dispose()
      if (live()) check.current = undefined
    }
  }

  function clearResult() {
    cancelCheck()
    setOutcome(undefined)
    setChecking(undefined)
    setTab((tab) => (tab === 'result' ? 'console' : tab))
  }

  function run(inspect = false) {
    if (!ready || mode === 'loading') return
    if (running) return sim.pause()
    cancelHelp()
    setReference(false)
    setPreviewError('')
    if (inspect) show('preview')
    else {
      clearResult()
      sim.setLogs([])
      setTab('console')
    }
    const script = code
    function settle(result: RunOutcome) {
      setOutcome(result)
      if (!recorded.current) {
        update({ runs: current.current.runs + 1 })
        if (!result.passed) failed(script, result.error ?? `${result.progress}. ${result.feedback}`)
      }
      if (result.passed) void checkHidden(script, result)
    }
    sim.run(
      script,
      language,
      [],
      0,
      ({ after, steps }: RunResult) => {
        const error = steps.find((step) => step.error)?.message
        const { done, progress, feedback } = exercise.check(after, steps)
        settle({
          passed: done && !error,
          progress,
          feedback: error ? 'The script stopped before the check.' : feedback,
          ...(error && { error }),
        })
      },
      (error) => {
        // A preview shows its own errors. A runtime that fails to load is not the learner’s mistake.
        if (inspect || /runtime/.test(error)) return setPreviewError(error)
        settle({
          passed: false,
          progress: 'Script stopped',
          feedback: 'The script stopped before the check.',
          error,
        })
      },
      inspect,
    )
  }
  const [previewError, setPreviewError] = useState('')

  function resetField() {
    clearResult()
    cancelHelp()
    sim.commit(setup.farm)
    sim.setLogs([])
    sim.setLine(0)
    setReference(false)
  }

  function replace(script: string) {
    resetField()
    update({ drafts: { ...current.current.drafts, [language]: script } })
  }

  function edit(script: string) {
    // A result belongs to the script that ran.
    if (check.current || (checking && !recorded.current)) clearResult()
    update({ drafts: { ...current.current.drafts, [language]: script } })
  }

  function switchLanguage(next: Language) {
    if (next === language) return
    resetField()
    update({ language: next, advice: undefined, attempts: [] })
    onLanguage(next)
  }

  async function askForHelp(
    level: HelpLevel,
    service: LearnService | null = gemini.service ?? null,
  ) {
    cancelHelp()
    setHelpError('')
    const planner = createPlanner()
    const abort = new AbortController()
    const job = { planner, abort }
    help.current = job
    const live = () => help.current === job
    setHelping(service ? 'gemini' : 'builtin')
    const own = {
      ...assignment,
      language,
      solution:
        language === assignment.language ? assignment.solution : exercise.solution[language],
      source: language === assignment.language ? assignment.source : ('builtin' as const),
    }
    const last =
      outcome && !outcome.passed
        ? (outcome.error ?? `${outcome.progress}. ${outcome.feedback}`)
        : ''
    try {
      const answer = await getHelp(exercise, own, code, last, current.current.attempts, {
        plan: planner.plan,
        service: service ?? undefined,
        signal: abort.signal,
      })
      if (!live()) return
      update({
        advice: { ...answer, about: code, shown: level },
        help: recorded.current
          ? current.current.help
          : (Math.max(current.current.help, level) as HelpLevel),
      })
      if (level >= 2 && answer.rows.length) changeView('rows')
    } catch (e) {
      if (live()) setHelpError((e as Error).message)
    } finally {
      planner.dispose()
      if (live()) {
        help.current = undefined
        setHelping(undefined)
        if (service) gemini.refresh()
      }
    }
  }

  function reach(level: HelpLevel) {
    if (!advice) return void askForHelp(level)
    update({
      advice: { ...advice, shown: level },
      help: recorded.current ? work.help : (Math.max(work.help, level) as HelpLevel),
    })
    if (level === 2 && advice.rows.length && !stale) changeView('rows')
  }

  function closePanel() {
    if (panel === 'preview' && running) sim.stop(true)
    setPreviewError('')
    show(null)
  }

  const muteLabel = ready && sound.muted ? 'Unmute game' : 'Mute game'
  const info = conceptInfo[exercise.concept]
  const primary = done
    ? { label: demo ? 'Back to both learners' : 'Next exercise', go: onContinue }
    : { label: 'Get help', go: () => open('help') }
  const tabs: [Tab, string, typeof BookOpen][] = [
    ['task', 'Task', BookOpen],
    ['console', 'Console', Terminal],
    ['help', 'Help', LifeBuoy],
    ...(checking ? [['result', 'Result', ClipboardCheck] as [Tab, string, typeof BookOpen]] : []),
  ]

  return (
    <>
      {!ready && <FarmLoading slot="sprout" name={exercise.title} status="Preparing your field…" />}
      <main className={cn('app farmHud learnExercise', wide && 'wide')} inert={!ready}>
        <FieldView
          sim={sim}
          wide={wide}
          setWide={setWide}
          choose={sim.choose}
          run={() => run()}
          action={runLabel(mode)}
          open={() => show('map')}
          coachRows={coachRows}
          next={primary.go}
          nextLabel={primary.label}
          status={
            <header className="farmStatus">
              <button className="glass" onClick={back}>
                <ArrowLeft size={16} /> {backLabel}
              </button>
              <span className="glass learnPosition">
                <b>{info.name}</b>
                <span>{demo ? 'Demo' : `Exercise ${position}`}</span>
              </span>
              <button
                className="glass guide"
                aria-label={muteLabel}
                title={muteLabel}
                onClick={() => sound.toggle('muted')}
              >
                {ready && sound.muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
            </header>
          }
          mission={
            <div className="learnGoal">
              <h1 className="eyebrow">{exercise.title}</h1>
              <p>{exercise.goal}</p>
              <FieldStrip exercise={exercise} reveal={done || verdict === 'shortcut'} />
              <p className="goalProgress">{progress}</p>
            </div>
          }
        />
        <Workspace>
          <ScriptPane
            run={() => run()}
            preview={() => run(true)}
            sim={sim}
            language={language}
            code={code}
            change={edit}
            coachLine={(showPlace && advice.line) || undefined}
            onReady={() => setEditorReady(true)}
            reference={reference}
            setReference={setReference}
            switchLanguage={switchLanguage}
          >
            <button
              type="button"
              className="icon"
              title="Restore starter script"
              aria-label="Restore starter script"
              disabled={running || code === exercise.starter[language]}
              onClick={() => setAsking('restore')}
            >
              <RotateCcw />
            </button>
          </ScriptPane>
          <RunBar
            sim={sim}
            previewing={panel === 'preview'}
            run={() => run()}
            preview={() => run(true)}
          />
          <div className="bottom" ref={bottom}>
            <nav className="tabs consoleTabs" aria-label="Exercise">
              {tabs.map(([id, label, Icon]) => (
                <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
                  <Icon /> {label}
                </button>
              ))}
            </nav>
            {tab === 'task' && (
              <div className="taskPanel" role="region" aria-label="Task">
                {assignment.gap && (
                  <div className="taskWhy">
                    <SourceTag source={assignment.source} />
                    <p>
                      <b>
                        <Inline>{assignment.gap}</Inline>
                      </b>{' '}
                      <Inline>{assignment.reason}</Inline>
                    </p>
                  </div>
                )}
                <p>
                  <Inline>{exercise.idea[language]}</Inline>
                </p>
                <p>
                  <Inline>{exercise.note}</Inline>
                </p>
                <p className="learnQuiet">
                  Edit the script, then run it. Every run starts on a fresh field. When your field
                  passes, the same script is tested on fields you haven’t seen.
                </p>
                {storageWarning && (
                  <p className="learnError">
                    Browser storage is blocked or full. Your progress lasts until you leave this
                    page.
                  </p>
                )}
                {!demo && !saved && (
                  <button
                    className="textLink"
                    disabled={running || grading}
                    onClick={() => setAsking('skip')}
                  >
                    Skip this exercise
                  </button>
                )}
              </div>
            )}
            {tab === 'console' && (
              <div className="logs" ref={log} role="log">
                {!sim.logs.length && !outcome && (
                  <div className="sub">Run your script to see what the tractor does.</div>
                )}
                {sim.logs.map(({ text, tone }, i) => (
                  <div key={i} className={tone}>
                    {text}
                  </div>
                ))}
                {outcome && !running && (
                  <>
                    {!outcome.error && (
                      <div className={outcome.passed ? 'success' : 'runFeedback'}>
                        {outcome.progress}. {outcome.feedback}
                      </div>
                    )}
                    {!outcome.passed && !saved && (
                      <button className="link" onClick={() => open('help')}>
                        Stuck? Get help
                      </button>
                    )}
                  </>
                )}
                {previewError && !panel && <div className="error">{previewError}</div>}
              </div>
            )}
            {tab === 'help' && (
              <HelpLadder
                state={{
                  advice,
                  level: advice?.shown ?? 0,
                  used: work.help > 0,
                  stale,
                  asking: helping,
                  error: helpError,
                }}
                disabled={running || grading || !!helping}
                recorded={saved}
                reach={reach}
                renew={() => void askForHelp(advice?.shown ?? 1)}
                skipGemini={() => void askForHelp(advice?.shown ?? 1, null)}
                use={(script) => {
                  replace(script)
                  sim.append('The solution is in your editor. Read it, then run it.', 'success')
                  setTab('console')
                }}
              />
            )}
            {tab === 'result' && checking && (
              <ResultPanel
                exercise={exercise}
                checking={checking}
                help={work.help}
                demo={demo}
                onContinue={() => {
                  if (checking.grade?.verdict === 'shortcut')
                    finish('shortcut', code, evidenceOf(checking.grade))
                  onContinue()
                }}
                onImprove={() => setTab('task')}
                onRetry={() => outcome && void checkHidden(code, outcome)}
              />
            )}
          </div>
        </Workspace>
        {panel && (
          <GameMenu
            title={titles[panel]}
            back={closePanel}
            className={cn(panel === 'preview' && 'previewMenu')}
          >
            {panel === 'map' ? (
              <>
                <p>{exercise.goal}</p>
                <FieldMap
                  farm={farm}
                  field={field}
                  busy={running}
                  paused={mode === 'paused'}
                  fromGarage={false}
                />
              </>
            ) : (
              <RunPreview
                farm={setup.farm}
                fieldId={0}
                clips={sim.preview}
                error={previewError}
                close={closePanel}
                play={(single) => {
                  if (!sim.preview?.length) return
                  clearResult()
                  sim.setLogs([])
                  setTab('console')
                  show(null)
                  if (single) sim.step()
                  else sim.pause()
                }}
              />
            )}
          </GameMenu>
        )}
      </main>
      {asking === 'restore' && (
        <Ask
          title="Restore the starter?"
          yes="Restore"
          no="Keep my script"
          onNo={() => setAsking(null)}
          onYes={() => {
            setAsking(null)
            replace(exercise.starter[language])
          }}
        >
          <p>This replaces the script in your editor. Your help and runs stay counted.</p>
        </Ask>
      )}
      {asking === 'skip' && (
        <Ask
          title="Skip this exercise?"
          yes="Skip it"
          no="Keep going"
          onNo={() => setAsking(null)}
          onYes={() => {
            setAsking(null)
            finish('skipped', code)
            onContinue()
          }}
        >
          <p>
            It’s saved as skipped. Your next exercise practices the same idea on a different field.
          </p>
        </Ask>
      )}
    </>
  )
}
