import { writeFarm, type Farm as Save, type Slot } from '@/lib/saves'
import './simulation.css'
import { useFarmAudio } from './useFarmAudio'
import { lazy, Suspense, useState, useEffect, useRef } from 'react'
import {
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Check,
  Coins,
  Volume2,
  VolumeX,
  Music,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Play,
  Square,
  Pause,
  Crosshair,
  Map as MapIcon,
  RotateCcw,
  Settings2,
  Sprout,
  Sun,
  Terminal,
  Trash2,
  X,
  Send,
  Code2,
  FolderOpen,
  Wheat,
  ArrowRight,
  Tractor,
  MapPin,
  RotateCw,
  LoaderCircle,
  Copy,
  ChartNoAxesColumn,
  ChevronsRight,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  advise,
  initial,
  mission,
  names,
  samples,
  scriptFor,
  starter,
  stages,
  type Farm,
  type Step,
} from '@/game/farm'
import { coach } from '@/game/coach'
import type { World, View } from '@/game/world'

const Editor = lazy(() => import('@/game/Editor'))
type Mode = 'idle' | 'loading' | 'running' | 'paused'
type Modal = 'guide' | 'settings' | 'examples' | 'reset' | 'stats' | 'restore' | null
type Log = { text: string; tone?: 'success' | 'error' | 'sub' }
const welcome: Log[] = [
  { text: 'AcreOS initialized.', tone: 'success' },
  { text: 'Tractor A84 connected.' },
  { text: 'Ready to run farm.py', tone: 'sub' },
]
const api = [
  [
    'field.rows',
    'The rows in North Field. Use field.rows[0] for the first row or field.rows[::2] for alternate rows.',
  ],
  ['row.index', 'Row position, starting from 0.'],
  ['row.state', '"soil" → "tilled" → "growing" → "ripe". Harvesting returns the row to soil.'],
  ['tractor.attach("cultivator")', 'Choose "cultivator", "seeder" or "harvester".'],
  [
    'tractor.work(row)',
    'Drive to the row and work the entire strip with the attached tool. A seed pass costs $25. Harvesting pays $125.',
  ],
  ['farm.wait(1)', 'Advance one day. Growing wheat becomes ripe.'],
  ['farm.day', 'Current day number.'],
  ['farm.balance', 'Available cash in dollars.'],
  ['farm.expand()', 'Buy two more rows for $600, up to 12 rows.'],
  ['farm.upgrade()', 'Boost tractor speed by 50% for $900.'],
  ['print("Hello, farm!")', 'Send text to the console.'],
]
function Logo() {
  return (
    <svg viewBox="0 0 36 34" width="35" height="32" fill="none" aria-hidden="true">
      <path fill="currentColor" d="M17 1 1 28h6L20 6zm5 8L10 29h6l9-15zm5 8-7 12h14z" />
      <path d="M0 32h35" stroke="currentColor" strokeWidth="2" />
    </svg>
  )
}
function Star() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
      <defs>
        <linearGradient id="ai" x1="0" x2="1" y1="0" y2="1">
          <stop stopColor="#52dfec" />
          <stop offset=".46" stopColor="#82a2ff" />
          <stop offset="1" stopColor="#e699fc" />
        </linearGradient>
      </defs>
      <path
        fill="url(#ai)"
        d="M12 0C13.7 7.7 16 10.1 24 12c-8 1.8-10.4 4.3-12 12C10.3 16.3 8 13.8 0 12 8 10.1 10.3 7.7 12 0Z"
      />
    </svg>
  )
}
function Python() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#66b7ee"
        d="M12 1C6 1 6 3 6 5v2h6v1H4C0 8 0 16 4 16h1v-2c0-2 2-3 4-3h6c2 0 3-1 3-3V5c0-3-1-4-6-4"
      />
      <path
        fill="#ffd45c"
        d="M12 23c6 0 6-2 6-4v-2h-6v-1h8c4 0 4-8 0-8h-1v2c0 2-2 3-4 3H9c-2 0-3 1-3 3v3c0 3 1 4 6 4"
      />
      <g fill="#222">
        <circle cx="9" cy="4" r="1" />
        <circle cx="15" cy="20" r="1" />
      </g>
    </svg>
  )
}
type GameProps = {
  slot: Slot
  save: Save
  onExit: (latest: Save | null) => void
}

export default function Game({ slot, save, onExit }: GameProps) {
  const latest = useRef(save)
  const progress = save.progress
  const [farm, setFarm] = useState(() => progress?.farm ?? initial())
  const [code, setCode] = useState(progress?.code ?? starter)
  const [mode, setMode] = useState<Mode>('idle')
  const [speed, setSpeed] = useState(progress?.speed ?? 1)
  const [logs, setLogs] = useState<Log[]>(welcome)
  const [line, setLine] = useState(0)
  const [active, setActive] = useState<Step>()
  const [driving, setDriving] = useState(false)
  const [overview, setOverview] = useState(progress?.follow === false)
  const [wide, setWide] = useState(false)
  const [ready, setReady] = useState(false)
  const [fallback, setFallback] = useState(false)
  const [modal, setModal] = useState<Modal>(null)
  const [reference, setReference] = useState(false)
  const [assistant, setAssistant] = useState(false)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState<{ note: string; code: string; label: string }>()
  const [thinking, setThinking] = useState(false)
  const [err, setErr] = useState('')
  const [finished, setFinished] = useState(false)
  const [missed, setMissed] = useState<number[]>([])
  const [backup, setBackup] = useState<string>()
  const [follow, setFollow] = useState(progress?.follow ?? true)
  const [saved, setSaved] = useState(true)
  const canvas = useRef<HTMLCanvasElement>(null)
  const world = useRef<World | null>(null)
  const meterFill = useRef<HTMLDivElement>(null)
  const logArea = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const pyWorker = useRef<Worker | null>(null)
  const runSeq = useRef(0)
  const job = useRef<{ compiling?: boolean; frame?: number; timeout?: number }>({})
  const rate = useRef(speed),
    paused = useRef(false),
    current = useRef(farm),
    fraction = useRef(0)
  const autoFollow = useRef(follow)
  const request = useRef(0)
  const progressRef = useRef({ slot, farm, code, speed, follow })
  progressRef.current = { slot, farm, code, speed, follow }
  const saveTimer = useRef<number | undefined>(undefined)
  const dirtySave = useRef(false)
  const savedNonCode = useRef<{ slot: Slot; farm: Farm; speed: number; follow: boolean } | null>(
    null,
  )
  const running = mode !== 'idle'
  const objective = mission(farm)
  const working = active?.kind === 'work'

  const sound = useFarmAudio(
    mode === 'paused' ? 'off' : !working ? 'idle' : driving ? 'drive' : farm.tool,
  )
  const money = '$' + farm.balance.toLocaleString('en-US')
  function percentFor(f: Farm, step: Step | undefined, frac: number) {
    const obj = mission(f)
    const add = step?.kind === 'work' && f.rows[Number(step.value)] === obj.stage ? frac : 0
    return Math.round((100 * (obj.count + add)) / obj.total)
  }
  function dropWorker() {
    pyWorker.current?.terminate()
    pyWorker.current = null
  }
  function getWorker() {
    if (!pyWorker.current) {
      pyWorker.current = new Worker(new URL('../game/python.worker.ts', import.meta.url), {
        type: 'module',
      })
    }
    return pyWorker.current
  }
  function persist() {
    window.clearTimeout(saveTimer.current)
    saveTimer.current = undefined
    dirtySave.current = false
    const { slot: s, farm: f, code: c, speed: sp, follow: fl } = progressRef.current
    try {
      const next = { ...latest.current, progress: { farm: f, code: c, speed: sp, follow: fl } }
      writeFarm(s, latest.current, next)
      latest.current = next
      setSaved(true)
      return true
    } catch {
      setSaved(false)
      return false
    }
  }
  function append(text: string, tone?: Log['tone']) {
    setLogs((l) => [...l.slice(-100), { text, tone }])
  }
  function commit(f: Farm) {
    current.current = f
    setFarm(f)
    world.current?.draw(f)
  }
  function stop(silent = false) {
    const j = job.current
    if (j.compiling) dropWorker()
    window.clearTimeout(j.timeout)
    cancelAnimationFrame(j.frame ?? 0)
    job.current = {}
    paused.current = false
    fraction.current = 0
    if (meterFill.current)
      meterFill.current.style.width = percentFor(current.current, undefined, 0) + '%'
    setMode('idle')
    setActive(undefined)
    setLine(0)
    if (!silent) {
      world.current?.draw(current.current)
      append('Stopped. Completed rows kept.', 'sub')
    }
  }
  useEffect(() => {
    let alive = true
    import('@/game/world')
      .then(async (mod) => {
        if (!alive) return
        const w = await mod.makeWorld(canvas.current!, current.current)
        if (!alive) {
          w.dispose()
          return
        }
        world.current = w
        w.draw(current.current)
        if (!autoFollow.current) w.view('overview')
        setReady(true)
      })
      .catch((e) => {
        console.warn(e)
        if (alive) {
          setFallback(true)
          setReady(true)
        }
      })
    return () => {
      alive = false
      stop(true)
      dropWorker()
      world.current?.dispose()
      world.current = null
    }
  }, [])
  useEffect(() => {
    const cur = latest.current.progress
    if (
      cur &&
      cur.farm === farm &&
      cur.code === code &&
      cur.speed === speed &&
      cur.follow === follow &&
      savedNonCode.current?.slot === slot
    ) {
      return
    }
    const prev = savedNonCode.current
    const immediate =
      !prev ||
      prev.slot !== slot ||
      prev.farm !== farm ||
      prev.speed !== speed ||
      prev.follow !== follow
    savedNonCode.current = { slot, farm, speed, follow }
    if (immediate) {
      persist()
      return
    }
    dirtySave.current = true
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => {
      persist()
    }, 350)
  }, [slot, farm, code, speed, follow])
  useEffect(() => {
    const flush = () => {
      if (dirtySave.current) persist()
    }
    window.addEventListener('beforeunload', flush)
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('beforeunload', flush)
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [])
  useEffect(() => {
    if (logArea.current) logArea.current.scrollTop = logArea.current.scrollHeight
  }, [logs, assistant, finished])
  useEffect(() => {
    const element = dialog.current
    if (!element || element.open === Boolean(modal)) return
    if (modal) element.showModal()
    else element.close()
  }, [modal])
  function changeView(view: View) {
    if (view !== 'in' && view !== 'out') setOverview(view === 'overview')
    world.current?.view(view)
  }
  function fail(error: string) {
    stop(true)
    setErr(error)
    append(error, 'error')
    setLine(Number(error.match(/Line (\d+)/)?.[1]) || 0)
  }
  function run() {
    if (mode === 'loading' || !ready) return
    if (running) {
      paused.current = !paused.current
      setMode(paused.current ? 'paused' : 'running')
      return
    }
    if (dirtySave.current) persist()
    request.current++
    setThinking(false)
    setMissed([])
    setAssistant(false)
    setReference(false)
    setAnswer(undefined)
    setErr('')
    setLine(0)
    setFinished(false)
    append('Running farm.py…', 'success')
    setMode('loading')
    const id = ++runSeq.current
    const j: typeof job.current = (job.current = { compiling: true })
    const worker = getWorker()
    j.timeout = window.setTimeout(() => fail('Python failed to load. Try again.'), 15000)
    worker.onerror = () => {
      if (job.current !== j) return
      fail('Python could not start. Reload the page and try again.')
    }
    worker.onmessage = ({ data }) => {
      if (job.current !== j || data.id !== id) return
      clearTimeout(j.timeout)
      if (data.ready) {
        j.timeout = window.setTimeout(() => fail('Time limit reached. Check your loops.'), 2200)
        return
      }
      if (data.error) {
        fail(data.error)
        return
      }
      j.compiling = false
      const steps: Step[] = data.steps
      setMode('running')
      let i = 0,
        elapsed = 0,
        then = performance.now(),
        last = -1,
        shown = -1
      function tick(now: number) {
        if (job.current !== j) return
        const delta = Math.min(110, now - then)
        then = now
        if (!paused.current) {
          const step = steps[i]
          if (!step) {
            stop(true)
            setFinished(true)
            const final = current.current
            const prior = mission(farm).stage
            const gaps = final.rows.flatMap((s, i) => (s === prior ? [i + 1] : []))
            if (
              steps.some((s) => s.kind === 'work') &&
              gaps.length > 0 &&
              gaps.length < final.rows.length &&
              !steps.some((s) => s.kind === 'expand' || s.kind === 'wait')
            ) {
              setMissed(gaps)
              changeView('overview')
              append('Unfinished rows: ' + gaps.join(', '), 'error')
            } else if (final.harvests > farm.harvests) {
              const diff = final.balance - farm.balance
              append(
                'Sold ' +
                  (final.harvests - farm.harvests) +
                  ' rows of wheat · ' +
                  (diff >= 0 ? '+' : '−') +
                  '$' +
                  Math.abs(diff),
                'success',
              )
            } else append('Script finished.', 'success')
            return
          }
          if (last !== i) {
            fraction.current = 0
            setActive(step)
            setLine(step.line)
            last = i
            shown = -1
          }
          elapsed += delta * rate.current
          const ms =
            step.kind === 'work'
              ? current.current.turbo
                ? 3100
                : 4650
              : step.kind === 'print'
                ? 40
                : 420
          const t = Math.min(1, elapsed / ms)
          if (step.kind === 'work') {
            setDriving(world.current?.draw(current.current, step, t) ?? false)
            fraction.current = t
            if (Math.floor(t * 40) !== shown) {
              shown = Math.floor(t * 40)
              if (meterFill.current) {
                meterFill.current.style.width = percentFor(current.current, step, t) + '%'
              }
            }
          }
          if (t >= 1) {
            fraction.current = 0
            commit(step.state)
            append(step.message, step.kind === 'print' ? 'success' : undefined)
            elapsed = 0
            i++
            if (!autoFollow.current && step.kind === 'expand') changeView('overview')
          }
        }
        j.frame = requestAnimationFrame(tick)
      }
      j.frame = requestAnimationFrame(tick)
    }
    worker.postMessage({ id, code, farm })
  }
  const keyState = useRef({ modal, run })
  keyState.current = { modal, run }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' && !keyState.current.modal) setWide(false)
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !keyState.current.modal) {
        e.preventDefault()
        keyState.current.run()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  function replace(value: string) {
    request.current++
    setThinking(false)
    setAnswer(undefined)
    setBackup(code)
    setCode(value)
    setLine(0)
    setReference(false)
    setModal(null)
    setAssistant(false)
    setFinished(false)
    setErr('')
  }
  async function ask(prompt = '') {
    if (thinking || running) return
    setThinking(true)
    setAnswer(undefined)
    const id = ++request.current
    const local = advise(farm, code, err)
    try {
      const reply = await coach({
        data: {
          code,
          question:
            prompt.trim() || 'Explain the current field, any mistakes and the best next script.',
          image: world.current?.capture() ?? '',
          report: JSON.stringify({ farm, error: err, last: logs.slice(-3) }).slice(0, 3000),
        },
      })
      if (request.current === id)
        setAnswer(
          reply
            ? { ...reply, label: 'Gemini' }
            : { ...local, label: 'Local hint · Gemini key missing' },
        )
    } catch {
      if (request.current === id) setAnswer({ ...local, label: 'Local hint · Gemini unavailable' })
    } finally {
      if (request.current === id) setThinking(false)
    }
  }
  const action =
    mode === 'paused'
      ? 'Resume'
      : mode === 'running'
        ? 'Pause'
        : mode === 'loading'
          ? 'Starting…'
          : 'Run script'
  const percent = percentFor(farm, active, fraction.current)
  const label = mode === 'paused' ? 'Paused' : working ? 'Working' : running ? 'Running' : 'Idle'
  const title = modal
    ? {
        guide: 'Field guide',
        settings: 'Settings',
        examples: 'Example scripts',
        reset: 'Reset farm?',
        stats: 'North Field',
        restore: 'Restore starter script?',
      }[modal]
    : ''
  return (
    <main className={'app' + (wide ? ' wide' : '')}>
      <header className="top">
        <div className="brand">
          <Logo />
          Acre<span>OS</span>
        </div>
        <div className="divide" />
        <button className="place" onClick={() => setModal('stats')}>
          <MapPin size={16} />
          <span>{save.name}</span>
          <ChevronDown size={14} />
        </button>
        <div className="spacer" />
        <button className="stat" onClick={() => setModal('stats')}>
          <Sun className="yellow" size={19} />
          <span>Day {farm.day}</span>
        </button>
        <button className="stat cash" onClick={() => setModal('stats')}>
          <Coins className="yellow" size={18} />
          {money}
        </button>
        <div className="divide" />
        <button
          className="guide"
          title="Field guide"
          aria-label="Field guide"
          onClick={() => setModal('guide')}
        >
          <BookOpen size={17} />
          <span>Guide</span>
        </button>
        <button className="icon" title="Settings" onClick={() => setModal('settings')}>
          <Settings2 />
        </button>
      </header>
      {!saved && (
        <div role="alert" className="save-error">
          Progress isn’t saving. This slot changed or storage is unavailable. Copy your script
          before leaving.
        </div>
      )}
      <section className="field" aria-label="Farm simulation">
        <canvas
          ref={canvas}
          aria-label="3D field and A84 tractor"
          className={ready && !fallback ? 'shown' : ''}
        />
        {(!ready || fallback) && (
          <div className="substitute">
            <div className="soilpic" />
            <img src="/farm/rig.png" alt="Tractor" />
            {fallback && (
              <div className="rows">
                {farm.rows.map((r, i) => (
                  <div
                    key={i}
                    data-stage={r}
                    className={working && i === Number(active.value) ? 'moving' : ''}
                  >
                    {i + 1} · {r}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="vignette" />
        <button className="mission glass" onClick={() => setModal('stats')}>
          <div className="eyebrow">
            <Sprout size={16} />
            Objective
            <ChevronRight size={14} />
          </div>
          <b>{objective.title}</b>
          <div className="progress">
            <div className="meter">
              <div ref={meterFill} style={{ width: percent + '%' }} />
            </div>
            <span>
              {objective.count} / {objective.total} rows
            </span>
          </div>
        </button>
        <button
          title={wide ? 'Exit full view' : 'Full view'}
          className="glass icon expand"
          onClick={() => setWide(!wide)}
        >
          {wide ? <Minimize2 /> : <Maximize2 />}
        </button>
        {!fallback && (
          <div className="viewbar glass">
            <button title="Zoom in" onClick={() => changeView('in')}>
              <Plus />
            </button>
            <button title="Zoom out" onClick={() => changeView('out')}>
              <Minus />
            </button>
            <button title="Follow tractor" onClick={() => changeView('follow')}>
              <Crosshair />
            </button>
            <button
              title="Field overview"
              aria-pressed={overview}
              onClick={() => changeView('overview')}
            >
              <MapIcon />
            </button>
          </div>
        )}
        <button className="machine glass" onClick={() => setModal('stats')}>
          <img alt="" src="/farm/tractor.png" />
          <div>
            <b>A84 Tractor</b>
            <div className="muted">{names[farm.tool]}</div>
          </div>
          <div className="divide" />
          <div className="machineState">
            <i className={running ? 'live' : ''} />
            {label}
          </div>
        </button>
        {wide && (
          <button className="wideRun" onClick={run}>
            {mode === 'running' ? <Pause /> : <Play />}
            {action}
          </button>
        )}
      </section>
      <aside className="workspace">
        <nav className="tabs">
          <button aria-pressed={!reference} onClick={() => setReference(false)}>
            <Python />
            farm.py
          </button>
          <button aria-pressed={reference} onClick={() => setReference(true)}>
            <Code2 />
            API
          </button>
          <div className="spacer" />
          <button
            title="Example scripts"
            disabled={running}
            className="icon"
            onClick={() => setModal('examples')}
          >
            <FolderOpen />
          </button>
          <button
            title="Restore starter script"
            disabled={running}
            className="icon"
            onClick={() => setModal('restore')}
          >
            <RotateCcw />
          </button>
        </nav>
        <div className="editArea">
          <div className="editorShell" hidden={reference}>
            <Suspense fallback={<pre>{code}</pre>}>
              <Editor code={code} change={setCode} locked={running} line={line} />
            </Suspense>
          </div>
          {reference && (
            <div className="api">
              {api.map(([key, desc]) => (
                <div key={key}>
                  <code>{key}</code>
                  <p>{desc}</p>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="runbar">
          <Button className="run" disabled={!ready || mode === 'loading'} onClick={run}>
            {mode === 'loading' ? (
              <LoaderCircle className="spin" />
            ) : mode === 'running' ? (
              <Pause fill="currentColor" />
            ) : (
              <Play fill="currentColor" />
            )}
            {action}
            {!running && (
              <kbd suppressHydrationWarning>
                {typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'}{' '}
                ↵
              </kbd>
            )}
          </Button>
          <button className="square" title="Stop script" disabled={!running} onClick={() => stop()}>
            <Square fill="currentColor" />
          </button>
          <div className="speed">
            <ChevronsRight size={17} />
            {speed}×<ChevronDown size={13} />
            <select
              aria-label="Simulation speed"
              value={speed}
              onChange={(e) => {
                rate.current = Number(e.target.value)
                setSpeed(rate.current)
              }}
            >
              {[1, 2, 5, 10].map((s) => (
                <option key={s} value={s}>
                  {s}× speed
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="bottom">
          <nav className="tabs consoleTabs">
            <button aria-pressed={!assistant} onClick={() => setAssistant(false)}>
              <Terminal />
              Console
            </button>
            <button aria-pressed={assistant} onClick={() => setAssistant(true)}>
              <Star />
              Gemini
            </button>
            <div className="spacer" />
            <button
              className="icon"
              title={assistant ? 'Clear response' : 'Clear console'}
              onClick={() => {
                if (assistant) {
                  setAnswer(undefined)
                  setQuestion('')
                } else {
                  setLogs([])
                  setFinished(false)
                  setErr('')
                }
              }}
            >
              <Trash2 />
            </button>
          </nav>
          {assistant ? (
            <section className="ai">
              <div className="reply">
                {thinking ? (
                  <p>Checking your code and field…</p>
                ) : answer ? (
                  <>
                    <strong>{answer.label}</strong>
                    <p>{answer.note}</p>
                    <pre>{answer.code}</pre>
                    <button
                      disabled={running}
                      className="link"
                      onClick={() => replace(answer.code)}
                    >
                      <Copy />
                      Use this script
                    </button>
                  </>
                ) : (
                  <>
                    <strong>Ask Gemini about your field</strong>
                    <p>
                      Send your current view, script and farm state for a diagnosis. Without a
                      server key, you’ll get a local hint.
                    </p>
                  </>
                )}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  ask(question)
                }}
              >
                <input
                  aria-label="Ask Gemini"
                  maxLength={600}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Why did I miss some rows?"
                />
                <button title="Analyze field" disabled={thinking || running}>
                  <Send size={16} />
                </button>
              </form>
            </section>
          ) : (
            <div className="logs" ref={logArea} role="log">
              {logs.map(({ text, tone }, i) => (
                <div className={tone} key={i}>
                  <ChevronRight size={14} />
                  <span>{text}</span>
                </div>
              ))}
              {finished && missed.length === 0 && (
                <button className="link" onClick={() => replace(scriptFor(objective.stage))}>
                  Load next script · {objective.title}
                  <ArrowRight />
                </button>
              )}
              {(err || (finished && missed.length > 0)) && !running && (
                <button
                  className="link"
                  onClick={() => {
                    setAssistant(true)
                    ask()
                  }}
                >
                  <Star />
                  Diagnose with Gemini
                </button>
              )}
              {!running && backup !== undefined && !finished && (
                <button
                  className="link"
                  onClick={() => {
                    replace(backup)
                    setBackup(undefined)
                  }}
                >
                  <RotateCcw />
                  Restore previous script
                </button>
              )}
              {!running && !finished && !err && (
                <div className="prompt">
                  <ChevronRight />
                  <i />
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
      <dialog
        ref={dialog}
        onCancel={() => setModal(null)}
        onClick={(e) => {
          if (e.target === dialog.current) setModal(null)
        }}
      >
        <article>
          <header>
            <h2>{title}</h2>
            <button className="icon" aria-label="Close" onClick={() => setModal(null)}>
              <X />
            </button>
          </header>
          {modal === 'guide' && (
            <>
              <p>
                Program the A84 in Python. Run the starter script to cultivate North Field, then
                load the next script in the console.
              </p>
              {stages.map((s, i) => (
                <div className="entry" key={s}>
                  <b>
                    {i + 1}. {mission({ ...farm, rows: [s] }).title}
                  </b>
                  <p>{mission({ ...farm, rows: [s] }).description}</p>
                </div>
              ))}
              <p>
                Drag to orbit, scroll to zoom, or use the map to check coverage. Try “Debug skipped
                rows” on a fresh field and ask Gemini for a fix.
              </p>
              <p>
                Press Ctrl or ⌘ + Enter to run or pause. Stop keeps completed rows. Scripts run
                locally in MicroPython with a time limit and up to 300 commands.
              </p>
              <Button className="primary" onClick={() => setModal('examples')} disabled={running}>
                <FolderOpen />
                Example scripts
              </Button>
            </>
          )}
          {modal === 'stats' && (
            <>
              <div className="detail">
                <CalendarDays />
                Day {farm.day}
                <span>{money}</span>
              </div>
              <div className="detail">
                <Wheat />
                Rows harvested<span>{farm.harvests}</span>
              </div>
              <div className="detail">
                <Tractor />
                A84 engine<span>{farm.turbo ? 'Upgraded' : 'Standard'}</span>
              </div>
              <div className="detail">
                <ChartNoAxesColumn />
                Field size<span>{farm.rows.length} × 40 m rows</span>
              </div>
              <div className="rowList">
                {farm.rows.map((s, i) => (
                  <span data-stage={s} key={i}>
                    {i + 1} · {s}
                  </span>
                ))}
              </div>
              <p>
                {objective.description} Use the examples to expand the field or upgrade your
                tractor.
              </p>
              <Button
                className="primary"
                disabled={running}
                onClick={() => replace(scriptFor(objective.stage))}
              >
                Load script · {objective.title}
              </Button>
            </>
          )}
          {modal === 'examples' && (
            <>
              <p>Choose a script to load into farm.py. You can edit it before running.</p>
              {Object.entries(samples).map(([k, v]) => (
                <button key={k} className="example" disabled={running} onClick={() => replace(v)}>
                  <Python />
                  {k}
                  <ChevronRight />
                </button>
              ))}
            </>
          )}
          {modal === 'settings' && (
            <>
              <div className="detail">
                <Check />
                {saved
                  ? 'Saved in this browser'
                  : 'Unsaved changes · copy your script before leaving'}
              </div>
              <button
                className="example"
                onClick={() => {
                  autoFollow.current = !follow
                  setFollow(!follow)
                  changeView(follow ? 'overview' : 'follow')
                }}
              >
                <Crosshair />
                Follow tractor during runs<span>{follow ? 'On' : 'Off'}</span>
              </button>
              <button
                className="example"
                aria-pressed={!sound.muted}
                onClick={() => sound.toggle('muted')}
              >
                {sound.muted ? <VolumeX /> : <Volume2 />}
                Game sound<span>{sound.muted ? 'Off' : 'On'}</span>
              </button>
              <button
                className="example"
                disabled={sound.muted}
                aria-pressed={sound.music}
                onClick={() => sound.toggle('music')}
              >
                <Music />
                Background music<span>{sound.music ? 'On' : 'Off'}</span>
              </button>
              <button
                className="example"
                disabled={running}
                onClick={() => {
                  const ok = dirtySave.current ? persist() : saved
                  onExit(ok ? latest.current : null)
                }}
              >
                <FolderOpen />
                {saved ? 'Manage save & exit' : 'Leave without saving'}
                <ChevronRight />
              </button>
              <button className="example" disabled={running} onClick={() => setModal('reset')}>
                <RotateCw />
                Reset farm
                <ChevronRight />
              </button>
              <p>
                Gemini uses the server’s GEMINI_API_KEY when configured. Your field and script stay
                local until you request a diagnosis.
              </p>
            </>
          )}
          {modal === 'restore' && (
            <>
              <p>
                Replace your editor contents with the original cultivation example? Your farm stays
                as it is.
              </p>
              <Button className="primary" onClick={() => replace(starter)}>
                Restore script
              </Button>
            </>
          )}
          {modal === 'reset' && (
            <>
              <p>
                Start again with six rows, $1,250 and the starter script? This clears your progress
                and upgrades.
              </p>
              <Button
                className="primary"
                onClick={() => {
                  commit(initial())
                  replace(starter)
                  setBackup(undefined)
                  setAnswer(undefined)
                  setThinking(false)
                  request.current++
                  setLogs(welcome)
                  changeView(follow ? 'follow' : 'overview')
                }}
              >
                Reset farm
              </Button>
            </>
          )}
        </article>
      </dialog>
    </main>
  )
}
