import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Download,
  Map as MapIcon,
  Medal as MedalIcon,
  RotateCcw,
  Sun,
  Terminal,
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
import { Workspace } from '../Workspace'
import { PracticeSharedScriptDialog, useSharedScriptHash } from '../SharedScriptDialog'
import { useSimulation, type RunResult } from '../useSimulation'
import { challengeShareBaseUrl } from './challengeShare'
import type { Best } from './records'
import { ScorePanel, type Finished } from './ScorePanel'
import { medalFor, medalName, scoreRun, type Challenge, type Outcome } from './score'
import '../simulation.css'
import '../operations.css'
import '../practice/practice.css'

const titles = { preview: 'Script preview', map: 'Field map', restore: 'Replace your script?' }

type Props = {
  challenge: Challenge
  label: string
  next?: Challenge
  language: Language
  setLanguage: (next: Language) => void
  speed: number
  setSpeed: (speed: number) => void
  code: string
  change: (code: string) => void
  loadDraft: (code: string, language: Language) => void
  best?: Best
  save: (run: Best) => { previous?: Best; improved: boolean; saved: boolean }
}

export function ChallengeField({
  challenge,
  label,
  next,
  language,
  setLanguage,
  speed,
  setSpeed,
  code,
  change,
  loadDraft,
  best,
  save,
}: Props) {
  const navigate = useNavigate()
  const [setup] = useState(() => ({
    farm: challenge.start(),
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
  const [scores, showScores] = useState(false)
  const [outcome, setOutcome] = useState<Outcome>()
  const [finished, setFinished] = useState<Finished>()
  const [error, setError] = useState('')
  const [panel, show] = useState<keyof typeof titles | null>(null)
  const shared = useSharedScriptHash()
  const dialog = useRef<HTMLDialogElement>(null)
  const consoleArea = useRef<HTMLDivElement>(null)
  const scoreTab = useRef<HTMLButtonElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const { farm, field, running, mode, sound } = sim
  const passed = !!outcome?.done && !running
  const nextLabel = !passed ? 'Show medals' : next ? 'Next challenge' : 'All challenges'
  const { progress } = outcome ?? challenge.check(farm)
  const bestMedal = best && medalFor(challenge, language, best.score)

  useRunKeys(!!panel || (ready && !!shared.incoming), run, () => setWide(false))
  useEffect(() => {
    if (editorReady && sim.sceneReady) setReady(true)
  }, [editorReady, sim.sceneReady])
  useEffect(() => setSpeed(sim.speed), [sim.speed])
  useEffect(() => {
    const current = dialog.current!
    if (panel) {
      current.showModal()
      current.scrollTop = 0
    } else current.close()
  }, [panel])
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [sim.logs, outcome, scores])

  function close() {
    if (panel === 'preview' && running) sim.stop(true)
    show(null)
  }

  function clearResult() {
    setOutcome(undefined)
    setFinished(undefined)
    setError('')
  }

  function run(inspect = false) {
    if (!ready || mode === 'loading') return
    if (running) return sim.pause()
    setReference(false)
    setError('')
    if (inspect) show('preview')
    else {
      showScores(false)
      sim.setLogs([])
      clearResult()
    }
    function finish({ steps }: RunResult) {
      const result = scoreRun(challenge, steps, code, language)
      setOutcome(result)
      if (!result.score) return
      setFinished({ score: result.score, code, ...save({ score: result.score, code }) })
      showScores(true)
    }
    sim.run(code, language, [], 0, finish, setError, inspect)
  }

  function play(single: boolean) {
    if (!sim.preview?.length) return
    clearResult()
    showScores(false)
    sim.setLogs([])
    show(null)
    if (single) sim.step()
    else sim.pause()
  }

  function advance() {
    if (passed) return void navigate({ to: '/challenges', search: next ? { id: next.id } : {} })
    setWide(false)
    showScores(true)
    requestAnimationFrame(() => {
      scoreTab.current?.focus()
      consoleArea.current?.scrollIntoView({ block: 'nearest' })
    })
  }

  function replace(script: string) {
    change(script)
    sim.commit(setup.farm)
    sim.setLogs([])
    sim.setLine(0)
    clearResult()
    showScores(false)
    setReference(false)
    close()
  }

  function download() {
    showScores(false)
    try {
      const name = downloadProgram({ name: challenge.title, code, language })
      sim.append('Download started · ' + name, 'success')
    } catch {
      sim.append('Download unavailable. Copy your script from the editor.', 'error')
    }
  }

  const goal = (
    <button
      className="orderButton practiceGoal"
      onClick={() => show('map')}
      aria-label={challenge.title + ' · ' + challenge.goal + ' Inspect field map'}
    >
      <span className="eyebrow">
        <MapIcon size={15} /> {label}
        <ChevronRight size={14} />
      </span>
      <b>{challenge.title}</b>
      <span>{challenge.goal}</span>
      <span className="practiceProgress">
        {passed && <Check size={14} />}
        {progress}
      </span>
    </button>
  )

  return (
    <>
      {!ready && (
        <FarmLoading slot="wheat" name={challenge.title} status="Preparing challenge…" />
      )}
      <main className={cn('app practice challenge', wide && 'wide')} inert={!ready}>
        <header className="top">
          <Link className="leavePractice" to="/challenges" search={{}}>
            <ArrowLeft size={16} /> All challenges
          </Link>
          <div className="divide" />
          <h1>{challenge.title}</h1>
          <span className="bestMedal">
            <i className="medal" data-medal={bestMedal} aria-hidden="true" />
            <span>{best && !bestMedal ? 'Finished' : medalName(bestMedal)}</span>
          </span>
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
        <Workspace>
          <ScriptPane
            run={() => run()}
            preview={() => run(true)}
            sim={sim}
            language={language}
            code={code}
            change={change}
            onReady={() => setEditorReady(true)}
            reference={reference}
            setReference={setReference}
            switchLanguage={(value) => {
              setLanguage(value)
              clearResult()
              sim.setLogs([])
              sim.setLine(0)
              sim.commit(setup.farm)
            }}
            share={{
              name: challenge.title,
              baseUrl:
                typeof window === 'undefined'
                  ? undefined
                  : challengeShareBaseUrl(window.location.origin, challenge.id),
              onStatus: (text, isError) => {
                showScores(false)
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
              title="Load best or starter script"
              aria-label="Load best or starter script"
              disabled={running}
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
              <button aria-pressed={!scores} onClick={() => showScores(false)}>
                <Terminal />
                Console
              </button>
              <button aria-pressed={scores} ref={scoreTab} onClick={() => showScores(true)}>
                <MedalIcon />
                Medals
              </button>
            </nav>
            {scores ? (
              <ScorePanel
                challenge={challenge}
                language={language}
                best={best}
                finished={running ? undefined : finished}
              >
                {passed && (
                  <button className="link" onClick={advance}>
                    {nextLabel}
                    <ArrowRight />
                  </button>
                )}
              </ScorePanel>
            ) : (
              <div className="logs" ref={log} role="log">
                {!sim.logs.length && !running && !outcome && (
                  <>
                    <div className="success">
                      <ChevronRight />
                      <span>{challenge.goal}</span>
                    </div>
                    <div>
                      <ChevronRight />
                      <span>{challenge.tip}</span>
                    </div>
                    <div className="sub">
                      <ChevronRight />
                      <span>
                        Every run starts on the same farm. Use the equipment already there.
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
                {outcome && !running && (
                  <div className={passed ? 'success' : 'practiceFeedback'}>
                    {passed ? <Check /> : <ChevronRight />}
                    <span>{outcome.feedback}</span>
                  </div>
                )}
                {(outcome || error) && !running && (
                  <button className="link" onClick={advance}>
                    {nextLabel}
                    <ArrowRight />
                  </button>
                )}
              </div>
            )}
          </div>
        </Workspace>
        <dialog
          ref={dialog}
          className={cn(panel === 'preview' && 'previewDialog', panel === 'map' && 'operations')}
          aria-labelledby="challenge-dialog"
          onCancel={close}
          onClick={(event) => {
            if (event.target === event.currentTarget) close()
          }}
        >
          <article>
            <header>
              <h2 id="challenge-dialog">{panel && titles[panel]}</h2>
              <button className="icon" aria-label="Close" onClick={close}>
                <X />
              </button>
            </header>
            {panel === 'preview' && (
              <>
                <small>A preview is not scored. Play it to the end for a medal.</small>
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
                <p>{challenge.goal}</p>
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
                  This replaces your {languages[language].name} draft for this challenge. Your medals
                  and personal bests stay.
                </p>
                <Button className="primary" onClick={close}>
                  Keep editing
                </Button>
                {best && (
                  <button className="example" onClick={() => replace(best.code)}>
                    Load my best script <MedalIcon />
                  </button>
                )}
                <button className="example" onClick={() => replace(challenge.starter[language])}>
                  Restore starter script <RotateCcw />
                </button>
              </>
            )}
          </article>
        </dialog>
        <PracticeSharedScriptDialog
          incoming={ready ? shared.incoming : null}
          lessonTitle={challenge.title}
          contextHint={
            shared.incoming?.ok
              ? `Loading replaces your ${languages[shared.incoming.script.language].name} draft for ${challenge.title} without running it or changing your personal bests. If you run it and it beats your best, it replaces your best score and script.`
              : undefined
          }
          busy={running}
          onLoadEditor={(sharedCode, sharedLanguage) => {
            loadDraft(sharedCode, sharedLanguage)
            sim.commit(setup.farm)
            sim.setLogs([])
            sim.setLine(0)
            clearResult()
            showScores(false)
            setReference(false)
            sim.append(
              `Loaded shared ${languages[sharedLanguage].name} script into editor. Run it to compute its medal and score.`,
              'success',
            )
          }}
          onClose={shared.dismiss}
        />
      </main>
    </>
  )
}
