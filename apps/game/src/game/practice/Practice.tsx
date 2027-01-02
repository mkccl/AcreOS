import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Lightbulb,
  Map as MapIcon,
  RotateCcw,
  Sun,
  Terminal,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { FarmLoading } from '@/components/start-menu/farm-loading'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { CoachPanel, CoachTools, Star } from '../CoachPanel'
import { clockTime, harvestNote } from '../farm'
import { GameMenu } from '../GameMenu'
import { FieldMap } from '../FieldMap'
import { FieldView } from '../FieldView'
import { type Language, languages } from '../language'
import { downloadProgram } from '../programFiles'
import { RunPreview } from '../RunPreview'
import { RunBar, ScriptPane, runLabel, useRunKeys } from '../ScriptPane'
import { Workspace } from '../Workspace'
import { PracticeSharedScriptDialog, useSharedScriptHash } from '../SharedScriptDialog'
import { useCoach } from '../useCoach'
import { useSimulation, type RunResult } from '../useSimulation'
import { practiceCoach, type Attempt } from './coach'
import {
  applySolved,
  lessonIds,
  lessons,
  newSession,
  nextLesson,
  type Result,
  type Session,
} from './lessons'
import { loadSolved, rememberSolved } from './progress'
import '../simulation.css'
import '../operations.css'
import './practice.css'

const titles = {
  exercises: 'Coding exercises',
  preview: 'Script preview',
  map: 'Field map',
  restore: 'Restore starter script?',
  complete: 'Practice complete',
}

export function Practice() {
  const [session, setSession] = useState(newSession)
  const [storageWarning, setStorageWarning] = useState(false)
  const [index, select] = useState(0)
  const [focusPicker, setFocusPicker] = useState(false)
  const [language, setLanguage] = useState<Language>('python')
  const [speed, setSpeed] = useState(5)

  useEffect(() => {
    const saved = loadSolved(lessonIds)
    if (saved.size) setSession((all) => applySolved(all, saved))
  }, [])

  const change = useCallback(
    (code: string) => {
      setSession((all) =>
        all.map((entry, i) =>
          i === index ? { ...entry, drafts: { ...entry.drafts, [language]: code } } : entry,
        ),
      )
    },
    [index, language],
  )
  const loadDraft = useCallback(
    (code: string, targetLanguage: Language) => {
      setLanguage(targetLanguage)
      setSession((all) =>
        all.map((entry, i) =>
          i === index
            ? { ...entry, drafts: { ...entry.drafts, [targetLanguage]: code } }
            : entry,
        ),
      )
    },
    [index],
  )

  const solve = useCallback(() => {
    const solvedIds = [
      ...session.flatMap((entry, i) => (entry.solved ? [lessons[i].id] : [])),
      lessons[index].id,
    ]
    const { solved, persisted } = rememberSolved(solvedIds, lessonIds)
    setStorageWarning(!persisted)
    setSession((all) => applySolved(all, solved))
  }, [index, session])
  return (
    <PracticeField
      key={index}
      session={session}
      storageWarning={storageWarning}
      focusPicker={focusPicker}
      index={index}
      speed={speed}
      select={(next, rate) => {
        setSpeed(rate)
        setFocusPicker(true)
        select(next)
      }}
      language={language}
      setLanguage={setLanguage}
      change={change}
      loadDraft={loadDraft}
      solve={solve}
    />
  )
}

type Props = {
  session: Session
  storageWarning: boolean
  focusPicker: boolean
  index: number
  speed: number
  select: (next: number, speed: number) => void
  language: Language
  setLanguage: (next: Language) => void
  change: (code: string) => void
  loadDraft: (code: string, language: Language) => void
  solve: () => void
}

function PracticeField({
  session,
  storageWarning,
  focusPicker,
  index,
  speed,
  select,
  language,
  setLanguage,
  change,
  loadDraft,
  solve,
}: Props) {
  const lesson = lessons[index]
  const code = session[index].drafts[language]
  const [setup] = useState(() => ({
    farm: lesson.start(),
    code,
    language,
    speed,
    follow: true,
  }))
  const [ready, setReady] = useState(false)
  const [editorReady, setEditorReady] = useState(false)
  const sim = useSimulation(setup, ready, 'practice')
  const [reference, setReference] = useState(false)
  const [wide, setWide] = useState(false)
  const [hints, setHints] = useState(false)
  const [result, setResult] = useState<Result>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState<Attempt>()
  // The draft a coach fix replaced.
  const [replaced, setReplaced] = useState<string>()
  const [panel, show] = useState<keyof typeof titles | null>(null)
  const shared = useSharedScriptHash()
  const pickerButton = useRef<HTMLButtonElement>(null)
  const exerciseButtons = useRef<Array<HTMLButtonElement | null>>([])
  const consoleArea = useRef<HTMLDivElement>(null)
  const hintTab = useRef<HTMLButtonElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const { farm, field, running, mode, sound } = sim
  const progress = result ?? lesson.check(farm)
  const next = nextLesson(session, index)
  const passed = !!result?.done && !running
  const solved = session.filter((entry) => entry.solved).length
  const nextLabel = passed ? (next === undefined ? 'View results' : 'Next exercise') : 'Show hints'

  const practice = practiceCoach(lesson, setup.farm, code, language, attempt)
  const tutor = useCoach(sim, code, language, error, {
    practice,
    checkOnMount: practice.guestAllowed,
  })
  // The coach's rows belong to the field the script controls.
  const coachRows = field.id === 0 ? tutor.rows : undefined
  const coach = {
    ...tutor,
    viewRows() {
      sim.choose(0)
      tutor.viewRows()
      // On narrow screens the field sits above the editor. Wait for focus to return.
      requestAnimationFrame(() => consoleArea.current?.closest('main')?.scrollTo({ top: 0 }))
    },
  }
  const resumeLesson = !!tutor.answer && !tutor.stale

  useRunKeys(!!panel || tutor.visible || (ready && !!shared.incoming), run, () => setWide(false))
  useEffect(() => {
    if (editorReady && sim.sceneReady) setReady(true)
  }, [editorReady, sim.sceneReady])
  useEffect(() => {
    if (ready && focusPicker) pickerButton.current?.focus()
  }, [ready, focusPicker])
  useEffect(() => {
    if (panel !== 'exercises') return
    const active = exerciseButtons.current[index]
    active?.focus()
    active?.scrollIntoView({ block: 'nearest' })
  }, [panel, index])
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [sim.logs, result, hints, replaced])

  function close() {
    if (panel === 'preview' && running) sim.stop(true)
    show(null)
  }

  function onExerciseListKeyDown(event: KeyboardEvent<HTMLOListElement>) {
    const focused = exerciseButtons.current.findIndex((button) => button === document.activeElement)
    if (focused < 0) return
    let target = -1
    if (event.key === 'ArrowDown') target = (focused + 1) % lessons.length
    else if (event.key === 'ArrowUp') target = (focused - 1 + lessons.length) % lessons.length
    else if (event.key === 'Home') target = 0
    else if (event.key === 'End') target = lessons.length - 1
    if (target < 0) return
    event.preventDefault()
    exerciseButtons.current[target]?.focus()
    exerciseButtons.current[target]?.scrollIntoView({ block: 'nearest' })
  }

  function forgetAttempt() {
    tutor.clear()
    setAttempt(undefined)
  }

  function edit(value: string) {
    tutor.cancel()
    change(value)
  }

  function run(inspect = false) {
    if (!ready || mode === 'loading') return
    if (running) return sim.pause()
    setReference(false)
    setHints(false)
    setError('')
    if (inspect) {
      tutor.cancel()
      show('preview')
    } else {
      forgetAttempt()
      sim.setLogs([])
      setResult(undefined)
    }
    function finish({ before, after, steps }: RunResult) {
      const outcome = lesson.check(after, steps)
      setResult(outcome)
      setAttempt({ code, result: outcome, before, after, steps })
      if (outcome.done) {
        setReplaced(undefined)
        if (!session[index].solved) sound.play('achievement')
        solve()
      }
    }
    function fail(message: string) {
      tutor.clear()
      setError(message)
      setAttempt({ code, error: message })
    }
    sim.run(code, language, lesson.programs?.[language] ?? [], 0, finish, fail, inspect)
  }

  // Swaps the draft and returns to the original field for the next run.
  function swapDraft(value: string, previous?: string) {
    forgetAttempt()
    change(value)
    setReplaced(previous)
    sim.commit(setup.farm)
    sim.setLogs([])
    sim.setLine(0)
    setError('')
    setHints(false)
    setResult(undefined)
    setReference(false)
    setWide(false)
  }

  function applyFix(value: string) {
    swapDraft(value, code)
    sim.append('The coach’s fix is in your editor. Run it to solve the exercise.', 'success')
  }

  function play(single: boolean) {
    if (!sim.preview?.length) return
    forgetAttempt()
    setResult(undefined)
    sim.setLogs([])
    show(null)
    if (single) sim.step()
    else sim.pause()
  }

  function hint() {
    setWide(false)
    setHints(true)
    requestAnimationFrame(() => {
      hintTab.current?.focus()
      consoleArea.current?.scrollIntoView({ block: 'nearest' })
    })
  }

  function advance() {
    if (!passed) return hint()
    if (next === undefined) show('complete')
    else select(next, sim.speed)
  }

  function download() {
    setHints(false)
    try {
      const name = downloadProgram({ name: lesson.title, code, language })
      sim.append('Download started · ' + name, 'success')
    } catch {
      sim.append('Download unavailable. Copy your script from the editor.', 'error')
    }
  }

  const goal = (
    <button
      className="orderButton practiceGoal"
      onClick={() => show('map')}
      aria-label={lesson.title + ' · ' + lesson.goal + ' Inspect field map'}
    >
      <span className="eyebrow">
        <MapIcon size={15} /> Exercise {index + 1} of {lessons.length}
        <ChevronRight size={14} />
      </span>
      <b>{lesson.title}</b>
      <span>{lesson.goal}</span>
      <span className="practiceProgress">
        {passed && <Check size={14} />}
        {progress.progress}
      </span>
    </button>
  )

  return (
    <>
      {!ready && <FarmLoading slot="sprout" name={lesson.title} status="Preparing practice…" />}
      <main className={cn('app practice', wide && 'wide')} inert={!ready}>
        <header className="top">
          <Link className="leavePractice" to="/">
            <ArrowLeft size={16} /> Exit practice
          </Link>
          <div className="divide" />
          <nav aria-label="Coding exercises" className="practiceNav">
            <button
              type="button"
              className="practiceNavStep"
              aria-label="Previous exercise"
              title="Previous exercise"
              disabled={running || index === 0}
              onClick={() => select(index - 1, sim.speed)}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              ref={pickerButton}
              className="practicePicker"
              aria-expanded={panel === 'exercises'}
              aria-label={`Exercise ${index + 1} of ${lessons.length}: ${lesson.topic} · ${lesson.title}${session[index].solved ? ' · Completed' : ''}. ${solved} of ${lessons.length} solved. Open exercise list`}
              disabled={running}
              onClick={() => show('exercises')}
            >
              <span className="practiceBadge" data-solved={session[index].solved}>
                {session[index].solved ? <Check size={13} /> : index + 1}
              </span>
              <span className="practicePickerText">
                <b>{lesson.topic}</b>
                <span className="practicePickerTitle"> · {lesson.title}</span>
              </span>
              <span className="practiceCount">
                {index + 1}/{lessons.length}
              </span>
              <ChevronDown size={15} />
            </button>
            <button
              type="button"
              className="practiceNavStep"
              aria-label="Next exercise"
              title="Next exercise"
              disabled={running || index === lessons.length - 1}
              onClick={() => select(index + 1, sim.speed)}
            >
              <ChevronRight size={16} />
            </button>
          </nav>
          <div className="spacer" />
          <button
            className="stat clock"
            aria-label="Field map and shift time"
            onClick={() => show('map')}
          >
            <Sun className="yellow" size={17} />
            <span>Day {farm.day}</span>
            <time ref={sim.clock}>{clockTime(field.minutes)}</time>
          </button>
          <button
            className="icon"
            aria-label={ready && sound.muted ? 'Unmute game' : 'Mute game'}
            onClick={() => sound.toggle('muted')}
          >
            {ready && sound.muted ? <VolumeX /> : <Volume2 />}
          </button>
        </header>
        <FieldView
          sim={sim}
          coachRows={coachRows}
          wide={wide}
          setWide={setWide}
          action={runLabel(mode)}
          run={() => run()}
          next={advance}
          nextLabel={nextLabel}
          choose={sim.choose}
          open={() => show('map')}
          mission={goal}
        />
        <Workspace>
          <ScriptPane
            run={() => run()}
            preview={() => run(true)}
            sim={sim}
            language={language}
            code={code}
            change={edit}
            coachLine={tutor.line}
            onReady={() => setEditorReady(true)}
            reference={reference}
            setReference={setReference}
            switchLanguage={(value) => {
              forgetAttempt()
              setReplaced(undefined)
              setLanguage(value)
              setResult(undefined)
              setError('')
              sim.setLogs([])
              sim.setLine(0)
              sim.commit(setup.farm)
            }}
            share={{
              name: lesson.title,
              onStatus: (text, isError) => {
                setHints(false)
                sim.append(text, isError ? 'error' : 'success')
              },
            }}
          >
            <button
              type="button"
              className="icon"
              title="Download script"
              aria-label="Download script"
              disabled={running || !code.trim()}
              onClick={download}
            >
              <Download />
            </button>
            <button
              type="button"
              className="icon"
              title="Restore starter script"
              aria-label="Restore starter script"
              disabled={running || code === lesson.starter[language]}
              onClick={() => show('restore')}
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
          <div className="bottom" ref={consoleArea}>
            <nav className="tabs consoleTabs">
              <button aria-pressed={!hints} onClick={() => setHints(false)}>
                <Terminal />
                Console
              </button>
              <button aria-pressed={hints} ref={hintTab} onClick={() => setHints(true)}>
                <Lightbulb />
                Hints
              </button>
              <CoachTools
                tutor={tutor}
                disabled={running}
                onOpen={() => void tutor.open()}
                compact
              />
              <div className="spacer" />
              <button
                type="button"
                className="solvedCount"
                aria-label={`${solved} of ${lessons.length} solved. ${solved === lessons.length ? 'View results' : 'Open exercise list'}`}
                onClick={() => show(solved === lessons.length ? 'complete' : 'exercises')}
                disabled={running}
              >
                <Trophy size={14} />
                <span>
                  {solved}/{lessons.length}
                  <span className="solvedWord"> solved</span>
                </span>
              </button>
            </nav>
            {hints ? (
              <div className="lessonHints" key={language}>
                <p>{lesson.hints[language][0]}</p>
                <details>
                  <summary>Show a second hint</summary>
                  <p>{lesson.hints[language][1]}</p>
                </details>
              </div>
            ) : (
              <div className="logs" ref={log} role="log">
                {!sim.logs.length && !running && !result && (
                  <>
                    <div className="success">
                      <ChevronRight />
                      <span>{lesson.goal}</span>
                    </div>
                    {lesson.note && (
                      <div>
                        <ChevronRight />
                        <span>{lesson.note}</span>
                      </div>
                    )}
                    {lesson.harvests && (
                      <div>
                        <ChevronRight />
                        <span>{harvestNote}</span>
                      </div>
                    )}
                    <div>
                      <ChevronRight />
                      <span>
                        Run the starter, then edit it. Each run starts with a fresh field.
                      </span>
                    </div>
                    <div className="sub">
                      <ChevronRight />
                      <span>
                        {storageWarning
                          ? 'Browser storage is unavailable. Progress stays for this visit only.'
                          : 'Solved exercises are remembered in this browser. Drafts last until you leave practice.'}
                      </span>
                    </div>
                  </>
                )}
                {sim.logs.map(({ text, tone }, i) => (
                  <div key={i} className={tone}>
                    <ChevronRight />
                    <span>{text}</span>
                  </div>
                ))}
                {result && !running && (
                  <div className={passed ? 'success' : 'practiceFeedback'}>
                    {passed ? <Check /> : <ChevronRight />}
                    <span>{result.feedback}</span>
                  </div>
                )}
                {(result || error) && !running && (
                  <button className="link" onClick={advance}>
                    {nextLabel}
                    <ArrowRight />
                  </button>
                )}
                {(result || error) && !running && !passed && (tutor.available || resumeLesson) && (
                  <button
                    className="link"
                    disabled={!!tutor.phase}
                    aria-haspopup="dialog"
                    onClick={() => void tutor.open(!resumeLesson)}
                  >
                    <Star />
                    {resumeLesson ? 'Resume lesson' : 'Diagnose with Gemini'}
                  </button>
                )}
                {replaced !== undefined && replaced !== code && !running && (
                  <button className="link" onClick={() => swapDraft(replaced)}>
                    <RotateCcw />
                    Restore previous script
                  </button>
                )}
              </div>
            )}
          </div>
        </Workspace>
        {panel && (
          <GameMenu
            title={titles[panel]}
            back={close}
            backLabel="Back to practice"
            className={cn('practice', panel === 'preview' && 'previewMenu')}
          >
            {panel === 'exercises' && (
              <>
                <div className="practiceSummary">
                  <span>
                    <Trophy size={15} /> {solved} of {lessons.length} solved
                  </span>
                  <div className="practiceMeter" aria-hidden="true">
                    <span style={{ width: `${(100 * solved) / lessons.length}%` }} />
                  </div>
                </div>
                {storageWarning && (
                  <p className="practiceStorageNote">
                    Browser storage is blocked or full. Solved progress is kept for this visit only.
                  </p>
                )}
                <ol className="practiceList" onKeyDown={onExerciseListKeyDown}>
                  {lessons.map((item, i) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        ref={(node) => {
                          exerciseButtons.current[i] = node
                        }}
                        aria-current={index === i ? 'step' : undefined}
                        onClick={() => {
                          show(null)
                          if (i !== index) select(i, sim.speed)
                        }}
                      >
                        <span className="practiceBadge" data-solved={session[i].solved}>
                          {session[i].solved ? <Check size={13} /> : i + 1}
                        </span>
                        <span className="practiceListText">
                          <span className="practiceListHead">
                            <b>{item.topic}</b>
                            <span> · {item.title}</span>
                          </span>
                          <small>{item.goal}</small>
                        </span>
                        {session[i].solved && <span className="practiceDoneTag">Solved</span>}
                      </button>
                    </li>
                  ))}
                </ol>
              </>
            )}
            {panel === 'preview' && (
              <>
                <small>Each attempt starts from the original field.</small>
                <RunPreview
                  farm={setup.farm}
                  fieldId={0}
                  clips={sim.preview}
                  error={error}
                  play={play}
                  close={close}
                />
              </>
            )}
            {panel === 'map' && (
              <>
                <p>{lesson.goal}</p>
                {lesson.note && <small>{lesson.note}</small>}
                {farm.fields.length > 1 && (
                  <div className="practiceMapFields" role="group" aria-label="Inspect field">
                    {farm.fields.map((plot) => (
                      <button
                        type="button"
                        key={plot.id}
                        aria-pressed={plot.id === field.id}
                        onClick={() => sim.choose(plot.id)}
                      >
                        {plot.name}
                      </button>
                    ))}
                  </div>
                )}
                <FieldMap
                  farm={farm}
                  field={field}
                  busy={running}
                  paused={mode === 'paused'}
                  fromGarage={false}
                />
              </>
            )}
            {panel === 'restore' && (
              <>
                <p>
                  Replace your {languages[language].name} draft for this exercise? Your other drafts
                  and completed exercises stay intact.
                </p>
                <Button className="primary" onClick={close}>
                  Keep editing
                </Button>
                <button
                  className="example"
                  onClick={() => {
                    forgetAttempt()
                    setReplaced(undefined)
                    change(lesson.starter[language])
                    sim.commit(setup.farm)
                    sim.setLogs([])
                    sim.setLine(0)
                    setError('')
                    setHints(false)
                    setResult(undefined)
                    setReference(false)
                    close()
                  }}
                >
                  Restore starter script <RotateCcw />
                </button>
              </>
            )}
            {panel === 'complete' && (
              <>
                <p>
                  You solved all {lessons.length} coding exercises, from single-row loops to
                  two-field coordination. Try the automation demo or start a farm from the main
                  menu.
                </p>
                <p>
                  {storageWarning
                    ? 'Browser storage is blocked or full, so solved progress stays for this visit only. Drafts clear when you leave, so download any script you want to keep.'
                    : 'Solved exercises stay saved in this browser without changing your saved farms. Drafts clear when you leave, so download any script you want to keep.'}
                </p>
                <Link className="practiceLink" to="/demo">
                  Try automation demo <ArrowRight size={16} />
                </Link>
                <Link className="practiceLink" to="/">
                  Main menu <ArrowRight size={16} />
                </Link>
                <button className="example" onClick={() => show('exercises')}>
                  Browse exercises
                </button>
                <button className="example" onClick={close}>
                  Keep practicing
                </button>
              </>
            )}
          </GameMenu>
        )}
        <PracticeSharedScriptDialog
          incoming={ready ? shared.incoming : null}
          lessonTitle={lesson.title}
          busy={running}
          onLoadEditor={(sharedCode, sharedLanguage) => {
            forgetAttempt()
            setReplaced(undefined)
            loadDraft(sharedCode, sharedLanguage)
            sim.commit(setup.farm)
            sim.setLogs([])
            sim.setLine(0)
            setError('')
            setHints(false)
            setResult(undefined)
            setReference(false)
            sim.append(
              `Loaded shared ${languages[sharedLanguage].name} script into editor. Review and run when ready.`,
              'success',
            )
          }}
          onClose={shared.dismiss}
        />
      </main>
      <CoachPanel tutor={coach} apply={applyFix} />
    </>
  )
}
