import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  Check,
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
  X,
} from 'lucide-react'
import { FarmLoading } from '@/components/start-menu/farm-loading'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { clockTime } from '../farm'
import { FieldMap } from '../FieldMap'
import { FieldView } from '../FieldView'
import { type Language, languages } from '../language'
import { downloadProgram } from '../programFiles'
import { RunPreview } from '../RunPreview'
import { RunBar, ScriptPane, runLabel, useRunKeys } from '../ScriptPane'
import { PracticeSharedScriptDialog, useSharedScriptHash } from '../SharedScriptDialog'
import { useSimulation, type RunResult } from '../useSimulation'
import { lessons, newSession, nextLesson, type Result, type Session } from './lessons'
import '../simulation.css'
import '../operations.css'
import './practice.css'

const titles = {
  preview: 'Script preview',
  map: 'Field map',
  restore: 'Restore starter script?',
  complete: 'Practice complete',
}

export function Practice() {
  const [session, setSession] = useState(newSession)
  const [index, select] = useState(0)
  const [language, setLanguage] = useState<Language>('python')
  const [speed, setSpeed] = useState(5)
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
  return (
    <PracticeField
      key={index}
      session={session}
      index={index}
      speed={speed}
      select={(next, rate) => {
        setSpeed(rate)
        select(next)
      }}
      language={language}
      setLanguage={setLanguage}
      change={change}
      loadDraft={loadDraft}
      solve={() =>
        setSession((all) =>
          all.map((entry, i) => (i === index ? { ...entry, solved: true } : entry)),
        )
      }
    />
  )
}

type Props = {
  session: Session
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
  const [panel, show] = useState<keyof typeof titles | null>(null)
  const shared = useSharedScriptHash()
  const dialog = useRef<HTMLDialogElement>(null)
  const consoleArea = useRef<HTMLDivElement>(null)
  const hintTab = useRef<HTMLButtonElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const { farm, field, running, mode, sound } = sim
  const progress = result ?? lesson.check(farm)
  const next = nextLesson(session, index)
  const passed = !!result?.done && !running
  const solved = session.filter((entry) => entry.solved).length
  const nextLabel = passed ? (next === undefined ? 'View results' : 'Next exercise') : 'Show hints'

  useRunKeys(!!panel || (ready && !!shared.incoming), run, () => setWide(false))
  useEffect(() => {
    if (editorReady && sim.sceneReady) setReady(true)
  }, [editorReady, sim.sceneReady])
  useEffect(() => {
    const current = dialog.current!
    if (panel) {
      current.showModal()
      current.scrollTop = 0
    } else current.close()
  }, [panel])
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [sim.logs, result, hints])

  function close() {
    if (panel === 'preview' && running) sim.stop(true)
    show(null)
  }

  function run(inspect = false) {
    if (!ready || mode === 'loading') return
    if (running) return sim.pause()
    setReference(false)
    setHints(false)
    setError('')
    if (inspect) show('preview')
    else {
      sim.setLogs([])
      setResult(undefined)
    }
    function finish({ after, steps }: RunResult) {
      const outcome = lesson.check(after, steps)
      setResult(outcome)
      if (outcome.done) solve()
    }
    sim.run(code, language, [], 0, finish, setError, inspect)
  }

  function play(single: boolean) {
    if (!sim.preview?.length) return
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
          <nav aria-label="Coding exercises" className="practiceSteps">
            {lessons.map((item, i) => (
              <button
                key={item.id}
                aria-label={
                  item.topic + ' · ' + item.title + (session[i].solved ? ' · Completed' : '')
                }
                aria-current={index === i ? 'step' : undefined}
                disabled={running && i !== index}
                onClick={() => select(i, sim.speed)}
              >
                <span data-solved={session[i].solved}>
                  {session[i].solved ? <Check size={14} /> : i + 1}
                </span>
                {item.topic}
              </button>
            ))}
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
        <aside className="workspace">
          <ScriptPane
            sim={sim}
            language={language}
            code={code}
            change={change}
            onReady={() => setEditorReady(true)}
            reference={reference}
            setReference={setReference}
            switchLanguage={(value) => {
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
              <div className="spacer" />
              {solved === lessons.length ? (
                <button className="solvedCount" onClick={() => show('complete')} disabled={running}>
                  <Trophy size={14} /> {solved}/{lessons.length} solved
                </button>
              ) : (
                <span className="solvedCount">
                  <Trophy size={14} /> {solved}/{lessons.length} solved
                </span>
              )}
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
                    <div>
                      <ChevronRight />
                      <span>
                        Run the starter, then edit it. Each run starts with a fresh field.
                      </span>
                    </div>
                    <div className="sub">
                      <ChevronRight />
                      <span>Drafts last until you leave practice.</span>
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
              </div>
            )}
          </div>
        </aside>
        <dialog
          ref={dialog}
          className={cn(panel === 'preview' && 'previewDialog', panel === 'map' && 'operations')}
          aria-labelledby="practice-title"
          onCancel={close}
          onClick={(event) => {
            if (event.target === event.currentTarget) close()
          }}
        >
          <article>
            <header>
              <h2 id="practice-title">{panel && titles[panel]}</h2>
              <button className="icon" aria-label="Close" onClick={close}>
                <X />
              </button>
            </header>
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
                <FieldMap farm={farm} field={field} busy={running} paused={mode === 'paused'} />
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
                  You finished the row, watered the dry corn and delivered to the bistro. Try the
                  three-tractor demo or start a farm from the main menu.
                </p>
                <p>
                  Practice drafts clear when you leave. You can download them from the editor first.
                </p>
                <Link className="practiceLink" to="/demo">
                  Try automation demo <ArrowRight size={16} />
                </Link>
                <Link className="practiceLink" to="/">
                  Main menu <ArrowRight size={16} />
                </Link>
                <button className="example" onClick={close}>
                  Keep practicing
                </button>
              </>
            )}
          </article>
        </dialog>
        <PracticeSharedScriptDialog
          incoming={ready ? shared.incoming : null}
          lessonTitle={lesson.title}
          busy={running}
          onLoadEditor={(sharedCode, sharedLanguage) => {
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
    </>
  )
}
