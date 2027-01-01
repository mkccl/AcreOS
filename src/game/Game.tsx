import { writeFarm, type Farm as Save, type Progress, type Slot } from '@/lib/saves'
import { backupFilename, recoveryBackup } from '@/lib/backups'
import { downloadBackup } from '@/components/start-menu/import-backup'
import './simulation.css'
import './operations.css'
import { lazy, Suspense, useState, useEffect, useRef, useCallback } from 'react'
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Check,
  Coins,
  Monitor,
  Volume2,
  VolumeX,
  Music,
  Play,
  Square,
  Pause,
  ScanEye,
  StepForward,
  Crosshair,
  RotateCcw,
  Settings2,
  Sun,
  Terminal,
  Trash2,
  X,
  Send,
  Code2,
  FolderOpen,
  ArrowRight,
  MapPin,
  RotateCw,
  LoaderCircle,
  Copy,
  ChevronsRight,
  Truck,
  Warehouse,
  Store,
  CalendarClock,
  Save as SaveIcon,
  Search,
} from 'lucide-react'
import { FarmLoading } from '@/components/start-menu/farm-loading'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { clockTime, initial, money, type Program } from './farm'
import { activeOffer, canDeliver, capacity, deliver, stored } from './market'
import { advise, mission, samplesFor, skipsRows } from './scripts'
import { isLanguage, languages, type Language } from './language'
import { editDraft, selectDraft, loadDraft, type EditorDrafts } from './drafts'
import { ApiReference } from './ApiReference'
import { coach } from './coach'
import { Shop } from './Shop'
import { Contracts, Fields, Storage, type Trade } from './Business'
import { Programs } from './Programs'
import { FieldView } from './FieldView'
import { RunReportPanel } from './RunReportPanel'
import { RunPreview } from './RunPreview'
import { unlocks, useSimulation, welcome, type RunResult } from './useSimulation'
import type { EditorHandle } from './Editor'

const Editor = lazy(() => import('./Editor'))
const graphicsLabels = {
  unavailable: '3D unavailable',
  software: 'Software rendering',
  likely: 'Likely enabled',
  unknown: 'Unknown',
}
const titles = {
  guide: 'Field guide',
  settings: 'Settings',
  examples: 'Example scripts',
  reset: 'Reset farm?',
  discard: 'Leave without saving?',
  restore: 'Restore starter script?',
  advance: 'End the last day?',
  fields: 'Fields & tractors',
  contracts: 'Contracts',
  stock: 'Storage & market',
  programs: 'Scripts & schedules',
  report: 'Run report',
  preview: 'Script preview',
}
type Modal = keyof typeof titles | null
const departments = [
  ['contracts', Truck, 'Contracts'],
  ['stock', Warehouse, 'Storage'],
  ['shop', Store, 'Shop'],
  ['programs', CalendarClock, 'Schedules'],
] as const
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
function ScriptIcon({ language }: { language: Language }) {
  if (language === 'typescript')
    return (
      <span aria-hidden="true" className="tsIcon">
        TS
      </span>
    )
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
type GameProps =
  | { slot: Slot; save: Save; onExit: (latest: Save | null) => void }
  | {
      slot: null
      save: { name: string; progress: Progress }
      onExit: () => void
      onRestartDemo: () => void
    }

export default function Game(props: GameProps) {
  const { slot, save, onExit } = props
  const demo = slot === null
  const latest = useRef(demo ? null : save)
  const progress = save.progress
  const app = useRef<HTMLElement>(null)
  const [editorReady, setEditorReady] = useState(false)
  const editorMounted = useCallback(() => setEditorReady(true), [])
  const [ready, setReady] = useState(false)
  const sim = useSimulation(progress, ready, demo)
  const { farm, field, fieldId, running, mode, speed, follow, logs, line, append } = sim

  useEffect(() => {
    if (!sim.sceneReady || !editorReady) return
    // The scene has drawn its first frame, or the row view has mounted.
    // Wait for the visible artwork too, but let missing images degrade gracefully.
    const images = Array.from(app.current!.querySelectorAll('img'))
    if (sim.fallback) {
      const soil = new Image()
      soil.src = '/farm/soil.jpg'
      images.push(soil)
    }
    let cancelled = false
    Promise.allSettled([document.fonts.ready, ...images.map((image) => image.decode())]).then(
      () => {
        if (!cancelled) setReady(true)
      },
    )
    return () => {
      cancelled = true
    }
  }, [sim.sceneReady, sim.fallback, editorReady])

  const [editor, setEditor] = useState<EditorDrafts>(() => ({
    language: progress?.language ?? 'python',
    code: progress?.code ?? samplesFor('python')['One step'],
    backup: progress?.backup,
    loadedScript: progress?.loadedScript,
    otherDrafts: progress?.otherDrafts,
  }))
  const { language = 'python', code, backup, loadedScript } = editor
  const loadedCode = useRef(loadedScript ? code : undefined)
  const { file } = languages[language]
  const driveCommand =
    language === 'typescript' ? 'tractor.driveToField()' : 'tractor.drive_to_field()'
  const samples = samplesFor(language)
  const starter = demo
    ? ((progress?.language === language
        ? progress.code
        : progress?.otherDrafts?.[language]?.code) ?? samples['One step'])
    : samples['One step']
  const [programs, setPrograms] = useState<Program[]>(progress?.programs ?? [])
  const [wide, setWide] = useState(false)
  const [panel, setPanel] = useState<Modal | 'shop' | 'silo'>(null)
  const shopping = panel === 'shop' || panel === 'silo'
  const modal = shopping ? null : panel
  const shopTrigger = useRef<HTMLButtonElement>(null)
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>()
  const [reference, setReference] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const editorRef = useRef<EditorHandle>(null)
  const pendingSearch = useRef(false)
  const [assistant, setAssistant] = useState(false)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState<{ note: string; code: string; label: string }>()
  const [thinking, setThinking] = useState(false)
  const [err, setErr] = useState('')
  const [finished, setFinished] = useState(false)
  const [missed, setMissed] = useState(false)
  const [saved, setSaved] = useState(true)
  const [pendingAdvance, setPendingAdvance] = useState<number | 'step' | 'all'>(1)
  const [previewDays, setPreviewDays] = useState(0)
  const schedulePreview = modal === 'preview' && previewDays > 0
  const logArea = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const request = useRef(0)
  const objective = mission(farm, fieldId, language)
  const offer = activeOffer(farm)
  const { sound } = sim
  const pending = useRef<Progress | null>(null)
  const saveTimer = useRef<number | undefined>(undefined)

  function persist() {
    if (slot === null || !latest.current) return false
    window.clearTimeout(saveTimer.current)
    const update = pending.current
    if (!update) return saved
    try {
      const next = { ...latest.current, progress: update }
      writeFarm(slot, latest.current, next)
      pending.current = null
      latest.current = next
      setSaved(true)
      return true
    } catch {
      setSaved(false)
      return false
    }
  }

  useEffect(() => {
    if (slot === null || !latest.current) return
    pending.current = { farm, fieldId, ...editor, programs, speed, follow }
    const last = latest.current.progress
    // Keep completed passes and management actions durable. Coalesce editor keystrokes only.
    if (
      !loadedScript &&
      last?.farm === farm &&
      last.fieldId === fieldId &&
      last.language === language &&
      last.programs === programs &&
      last.backup === backup &&
      last.speed === speed &&
      last.follow === follow
    ) {
      window.clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(persist, 350)
    } else persist()
  }, [slot, farm, fieldId, editor, programs, speed, follow])
  useEffect(() => {
    if (slot === null) return
    function flush() {
      if (pending.current) persist()
    }
    function beforeLeave(event: BeforeUnloadEvent) {
      if (pending.current && !persist()) {
        event.preventDefault()
        event.returnValue = true
      }
    }
    window.addEventListener('beforeunload', beforeLeave)
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('beforeunload', beforeLeave)
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [slot])
  useEffect(() => {
    if (logArea.current) logArea.current.scrollTop = logArea.current.scrollHeight
  }, [logs, assistant, finished, backup])
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (modal) {
      element.scrollTop = 0
      if (!element.open) element.showModal()
      else if (modal === 'programs' && previewDays)
        element.querySelector<HTMLElement>('[aria-label="Preview schedule"]')?.focus()
      else element.querySelector<HTMLElement>('header button')?.focus()
    } else element.close()
  }, [modal])

  function show(next: typeof panel) {
    if ((modal === 'preview' || sim.preview) && running) sim.stop(true)
    // Release native dialog focus before the shop mounts its back button.
    if (next === 'shop' || next === 'silo') dialog.current?.close()
    setNotice(undefined)
    setPanel(next)
  }
  function report(text: string, error = false) {
    setNotice({ text, error })
    append(text, error ? 'error' : 'success')
    if (dialog.current) dialog.current.scrollTop = 0
  }
  function exitFarm() {
    if (demo) return onExit()
    if (!saved) return show('discard')
    if (persist()) onExit(latest.current)
    else report('This tab could not save. Your changes are still here.', true)
  }
  function recover() {
    if (!latest.current || !pending.current) return
    try {
      const copy = { ...latest.current, progress: pending.current }
      downloadBackup(recoveryBackup(copy), 'recovery-' + backupFilename(copy))
      report('Recovery download started. Use Import backup to restore it to an empty slot.')
    } catch (e) {
      report((e as Error).message, true)
    }
  }
  function invalidateHint() {
    request.current++
    setThinking(false)
    setAnswer(undefined)
    setErr('')
    setMissed(false)
    sim.setLine(0)
  }
  const trade: Trade = (change, message) => {
    if (running) return
    try {
      const next = change(farm)
      sim.commit(next)
      const reward = unlocks(farm, next)
      report(message + (reward ? ' · ' + reward : ''))
      invalidateHint()
      setFinished(true)
    } catch (e) {
      report((e as Error).message, true)
    }
  }
  const edit = useCallback((value: string) => {
    const source = loadedCode.current
    setEditor((current) => editDraft(current, value, source))
  }, [])
  function openDraft(next: EditorDrafts, showReference = false) {
    invalidateHint()
    loadedCode.current = next.loadedScript ? next.code : undefined
    setEditor(next)
    setReference(showReference)
    setWide(false)
    show(null)
    setAssistant(false)
    setFinished(false)
  }

  function replace(value: string, target = language) {
    openDraft(loadDraft(selectDraft(editor, target, value), value))
  }

  function complete({ before, after, fieldId: source, steps, days }: RunResult) {
    setFinished(true)
    const problems = steps.filter((s) => s.error && s.kind === 'notice')
    if (problems.length) {
      const last = problems.at(-1)!
      if (last.program)
        append(
          last.program +
            ' on ' +
            after.fields[last.field].name +
            ' needs attention · ' +
            last.message,
          'error',
        )
      return
    }
    const worked = steps.filter((s) => s.kind === 'work')
    if (worked.length && steps.every((s) => !s.program && s.kind !== 'wait' && s.kind !== 'buy')) {
      const prior = mission(before, source, language).stage
      const rows = after.fields[source].rows
      const gaps = rows.flatMap((r, i) =>
        r.state === prior && before.fields[source].rows[i].state === prior ? [i + 1] : [],
      )
      if (gaps.length > 0 && gaps.length < rows.length && skipsRows(code, language)) {
        setMissed(true)
        sim.changeView('overview')
        append('Unfinished rows · ' + gaps.join(', '), 'error')
        return
      }
    }
    const deliveries = after.deliveries - before.deliveries
    if (deliveries) {
      const receipt = steps.filter((s) => s.kind === 'deliver').at(-1)
      append(
        (receipt?.message ?? 'Order delivered') + ' · Balance ' + money(after.balance),
        'success',
      )
    } else if (after.missed > before.missed)
      append('Order missed. Your stock is safe. Choose another buyer.', 'error')
    else if (canDeliver(after))
      append('Order ready · Deliver to ' + activeOffer(after)?.name, 'success')
    else if (stored(after) === capacity(after))
      append('Storage full. Deliver an order or sell surplus crates.', 'error')
    else if (after.harvests > before.harvests)
      append('Storage · ' + stored(after) + ' / ' + capacity(after) + ' crates', 'success')
    else if (days)
      append(
        'Day ' +
          after.day +
          (after.contract?.due === after.day ? ' · Delivery due today' : ' · Morning complete'),
        'success',
      )
    else append('Script finished.', 'success')
  }
  function run(days = 0, inspect = false) {
    if (mode === 'loading' || !ready) return
    if (running) {
      sim.pause()
      return
    }
    if (!inspect && !days && code === samples.Grow && farm.contract?.due === farm.day) {
      advance(1)
      return
    }
    invalidateHint()
    setAssistant(false)
    if (!days) setReference(false)
    if (!inspect) setFinished(false)
    setPreviewDays(inspect ? days : 0)
    show(inspect ? 'preview' : null)
    if (pending.current) persist()
    sim.run(code, language, programs, days, complete, setErr, inspect)
  }
  function playPreview(single: boolean) {
    if (!sim.preview?.length) return
    if (schedulePreview && farm.contract?.due === farm.day) {
      setPendingAdvance(single ? 'step' : 'all')
      setPanel('advance')
      return
    }
    // Keep the worker's original plan. Dismissing the dialog discards it.
    setPanel(null)
    setFinished(false)
    append(
      previewDays
        ? 'Advancing to day ' + sim.preview.at(-1)!.step.state.day + '…'
        : 'Running ' + file + '…',
      'success',
    )
    if (single) sim.step()
    else sim.pause()
  }
  function advance(days: number) {
    if (farm.contract?.due === farm.day) {
      setPendingAdvance(days)
      show('advance')
    } else run(days)
  }
  function choose(id: number) {
    if (id === fieldId) return
    sim.choose(id)
    if (!running) invalidateHint()
  }
  function next() {
    if (running) return
    if (objective.target !== undefined) {
      choose(objective.target)
    } else if (objective.action === 'deliver') {
      if (!offer) return
      show('contracts')
      trade(deliver, offer.name + ' delivered · +' + money(offer.reward))
    } else if (objective.action) show(objective.action)
    else if (code === objective.code) run()
    else replace(objective.code)
  }
  useEffect(() => {
    if (!reference && pendingSearch.current) {
      pendingSearch.current = false
      editorRef.current?.openSearch()
    }
  }, [reference])
  useEffect(() => {
    if (shopping) return () => shopTrigger.current?.focus()
  }, [shopping])
  const keyState = useRef({ shopping, modal, run })
  keyState.current = { shopping, modal, run }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      const { shopping, modal, run } = keyState.current
      if (modal) return
      if (e.key === 'Escape') {
        if (!shopping) setWide(false)
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !shopping) {
        e.preventDefault()
        run()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  async function ask(prompt = '') {
    if (thinking || running) return
    setThinking(true)
    setAnswer(undefined)
    const id = ++request.current
    const local = advise(farm, code, err, fieldId, language)
    try {
      const reply = await coach({
        data: {
          language,
          code,
          question:
            prompt.trim() || 'Explain the current field, any mistakes and the best next script.',
          image: sim.capture(),
          report: JSON.stringify({
            field,
            in_garage: field.last === -1,
            day: farm.day,
            balance: farm.balance,
            stock: farm.stock,
            capacity: capacity(farm),
            served: farm.served,
            order: offer,
            due: farm.contract?.due,
            error: err,
            last: logs.slice(-3),
          }).slice(0, 3000),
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
  const navigation = objective.action || objective.target !== undefined
  const firstPreview = demo && farm === progress?.farm && code === starter
  const nextLabel = firstPreview
    ? 'Preview delivery'
    : navigation
      ? objective.title
      : (code === objective.code ? 'Run · ' : 'Load · ') + objective.title
  const editorLocked = running && !sim.automatic
  const business = { farm, field, busy: running, trade, open: show }
  const manage = modal && (['fields', 'contracts', 'stock', 'programs'] as Modal[]).includes(modal)
  const game = (
    <main
      ref={app}
      inert={!ready || shopping}
      className={cn('app', wide && 'wide', shopping && 'away')}
    >
      <header className="top">
        {demo ? (
          <button className="exitDemo" onClick={onExit} title="Return to the main menu">
            <ArrowLeft size={16} /> Exit demo
          </button>
        ) : (
          <div className="brand">
            <Logo />
            Acre<span>OS</span>
          </div>
        )}
        <div className="divide" />
        <button className="place" title="Fields and tractors" onClick={() => show('fields')}>
          <MapPin size={16} />
          <span>{save.name}</span>
          <ChevronDown size={14} />
        </button>
        <nav className="farmNav" aria-label="Farm management">
          {departments.map(([key, Icon, text]) => (
            <button
              key={key}
              ref={key === 'shop' ? shopTrigger : undefined}
              onClick={() => show(key)}
              aria-label={text}
              title={text}
            >
              <Icon size={16} />
              <span>{text}</span>
              {key === 'stock' && <small>{stored(farm)}</small>}
              {((key === 'contracts' && canDeliver(farm)) ||
                (key === 'programs' && programs.some((p) => p.fields.length))) && <i />}
            </button>
          ))}
        </nav>
        <div className="spacer" />
        <button
          className="stat clock"
          title="Fields and tractors · Shift ends at 18:00"
          onClick={() => show('fields')}
        >
          <Sun className="yellow" size={18} />
          <span>Day {farm.day}</span>
          <time ref={sim.clock}>{clockTime(field.minutes)}</time>
        </button>
        <button className="stat cash" title="Equipment shop" onClick={() => show('shop')}>
          <Coins className="yellow" size={17} />
          {money(farm.balance)}
        </button>
        <div className="divide" />
        <button
          className="guide"
          title="Field guide"
          aria-label="Field guide"
          onClick={() => show('guide')}
        >
          <BookOpen size={17} />
          <span>Guide</span>
        </button>
        <button
          className="icon"
          aria-label="Settings"
          title="Settings"
          onClick={() => show('settings')}
        >
          <Settings2 />
        </button>
      </header>
      <FieldView
        sim={sim}
        wide={wide}
        setWide={setWide}
        action={action}
        run={() => run()}
        next={firstPreview ? () => run(0, true) : next}
        nextLabel={nextLabel}
        choose={choose}
        advance={() => advance(1)}
        open={show}
      />
      <aside className="workspace">
        <nav className="tabs">
          <button aria-pressed={!reference} onClick={() => setReference(false)}>
            <ScriptIcon language={language} />
            {file}
          </button>
          <button aria-pressed={reference} onClick={() => setReference(true)}>
            <Code2 />
            API
          </button>
          <select
            className="language"
            aria-label="Script language"
            title="Switch language · each draft is saved separately"
            value={language}
            disabled={editorLocked}
            onChange={(event) => {
              const next = event.target.value
              if (!isLanguage(next)) return
              const example =
                code === starter ? samplesFor(next)['One step'] : mission(farm, fieldId, next).code
              openDraft(selectDraft(editor, next, example), reference)
            }}
          >
            {Object.entries(languages).map(([id, option]) => (
              <option key={id} value={id}>
                {option.name}
              </option>
            ))}
          </select>
          <div className="spacer" />
          <button
            title="Find and replace (Ctrl/⌘F)"
            aria-label={editorLocked ? 'Find in script' : 'Find and replace'}
            aria-pressed={!reference && searchOpen}
            disabled={!editorReady}
            className="icon"
            onClick={() => {
              if (reference) {
                pendingSearch.current = true
                setReference(false)
              } else {
                editorRef.current?.toggleSearch()
              }
            }}
          >
            <Search />
          </button>
          <button
            title="Save and schedule script"
            aria-label="Save and schedule script"
            disabled={running}
            className="icon"
            onClick={() => show('programs')}
          >
            <SaveIcon />
          </button>
          <button
            aria-label="Example scripts"
            title="Example scripts"
            disabled={running}
            className="icon"
            onClick={() => show('examples')}
          >
            <FolderOpen />
          </button>
          <button
            aria-label="Restore starter script"
            title="Restore starter script"
            disabled={running}
            className="icon"
            onClick={() => show('restore')}
          >
            <RotateCcw />
          </button>
        </nav>
        <div className="editArea">
          <div className="editorShell" hidden={reference}>
            <Suspense fallback={null}>
              <Editor
                ref={editorRef}
                language={language}
                code={code}
                change={edit}
                locked={editorLocked}
                line={line}
                onReady={editorMounted}
                onSearchOpenChange={setSearchOpen}
              />
            </Suspense>
          </div>
          {reference && <ApiReference language={language} />}
        </div>
        <div className="runbar">
          <Button className="run" disabled={!ready || mode === 'loading'} onClick={() => run()}>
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
          {!running || modal === 'preview' ? (
            <button
              className="square inspectScript"
              aria-label="Preview script"
              title="Preview without changing the farm"
              disabled={!ready || running}
              onClick={() => run(0, true)}
            >
              <ScanEye />
              Preview
            </button>
          ) : (
            <>
              {mode === 'paused' && (!sim.automatic || previewDays > 0) && (
                <button
                  className="square inspectScript"
                  aria-label="Run one step"
                  title="Run one step"
                  onClick={sim.step}
                >
                  <StepForward />
                  Step
                </button>
              )}
              <button
                className="square"
                aria-label="Stop script"
                title="Stop script"
                onClick={() => sim.stop()}
              >
                <Square fill="currentColor" />
              </button>
            </>
          )}
          <div className="speed">
            <ChevronsRight size={17} />
            {speed}×<ChevronDown size={13} />
            <select
              aria-label="Simulation speed"
              value={speed}
              onChange={(e) => sim.changeSpeed(Number(e.target.value))}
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
            {sim.report && !running && (
              <button className="reportLink" aria-haspopup="dialog" onClick={() => show('report')}>
                Run report
              </button>
            )}
            <div className="spacer" />
            <button
              className="icon"
              aria-label={assistant ? 'Clear response' : 'Clear console'}
              title={assistant ? 'Clear response' : 'Clear console'}
              onClick={() => {
                if (assistant) {
                  setAnswer(undefined)
                  setQuestion('')
                } else {
                  sim.setLogs([])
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
                <button
                  aria-label="Analyze field"
                  title="Analyze field"
                  disabled={thinking || running}
                >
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
              {!running && finished && !missed && (
                <button className="link" onClick={next}>
                  {navigation || code === objective.code
                    ? nextLabel
                    : 'Load next script · ' + objective.title}
                  <ArrowRight />
                </button>
              )}
              {(err || (finished && missed)) && !running && (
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
              {!running && backup !== undefined && backup !== code && (
                <button
                  className="link"
                  onClick={() => {
                    openDraft({ ...editor, code: backup, backup: undefined, loadedScript: false })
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
        aria-labelledby="modal-heading"
        className={cn(manage && 'operations', modal === 'preview' && 'previewDialog')}
        role={
          modal === 'reset' || modal === 'advance' || modal === 'restore' || modal === 'discard'
            ? 'alertdialog'
            : 'dialog'
        }
        onCancel={(event) => {
          if (schedulePreview) event.preventDefault()
          show(schedulePreview ? 'programs' : null)
        }}
        onClick={(e) => {
          if (e.target === dialog.current) show(null)
        }}
      >
        <article>
          <header>
            <h2 id="modal-heading">
              {schedulePreview
                ? 'Schedule preview'
                : demo && modal === 'reset'
                  ? 'Restart demo?'
                  : modal && titles[modal]}
            </h2>
            <button className="icon" aria-label="Close" onClick={() => show(null)}>
              <X />
            </button>
          </header>
          {notice && (
            <div
              role={notice.error ? 'alert' : 'status'}
              className={cn('receipt', notice.error && 'warning')}
            >
              {notice.text}
            </div>
          )}
          {modal === 'report' && sim.report && <RunReportPanel report={sim.report} />}
          {modal === 'preview' && (
            <RunPreview
              farm={farm}
              fieldId={fieldId}
              clips={sim.preview}
              error={err}
              mornings={previewDays}
              play={playPreview}
              close={() => show(schedulePreview ? 'programs' : null)}
            />
          )}
          {modal === 'contracts' && <Contracts {...business} />}
          {modal === 'stock' && <Storage {...business} />}
          {modal === 'fields' && (
            <Fields
              {...business}
              paused={mode === 'paused'}
              language={language}
              programs={programs}
              choose={choose}
              load={replace}
            />
          )}
          {(modal === 'programs' || schedulePreview) && (
            <div hidden={schedulePreview}>
              <Programs
                farm={farm}
                field={field}
                code={code}
                language={language}
                programs={programs}
                busy={running}
                load={replace}
                advance={advance}
                preview={(days) => run(days, true)}
                save={(next, message) => {
                  setPrograms(next)
                  report(message)
                }}
              />
            </div>
          )}
          {modal === 'advance' && (
            <>
              <p>
                {offer?.name} is due today. Advancing will miss the order and forfeit{' '}
                {money(offer?.reward ?? 0)}. You keep all your crops.
              </p>
              <Button className="primary" onClick={() => show('contracts')}>
                {canDeliver(farm) ? 'Review delivery' : 'View order'}
              </Button>
              <button
                className="example"
                onClick={() =>
                  typeof pendingAdvance === 'number'
                    ? run(pendingAdvance)
                    : playPreview(pendingAdvance === 'step')
                }
              >
                Advance anyway <ChevronRight />
              </button>
            </>
          )}
          {modal === 'guide' && (
            <>
              <p>
                Choose Python or TypeScript above the editor. Each language keeps its own draft. The
                API and examples follow your selection. Type <code>tractor.</code> to see available
                commands. TypeScript accepts type annotations without checking types.
              </p>
              <div className="entry">
                <b>Preview and step through a script</b>
                <p>
                  Preview checks your draft and any scheduled work it triggers without changing the
                  farm. Run one step to commit the next action and pause. Use Step to continue one
                  action at a time, Resume to finish, or Stop to keep only completed work.
                </p>
              </div>
              <div className="entry">
                <b>1. Supply the bakery</b>
                <p>
                  Run {file} to cultivate the first 8 m. Repeat{' '}
                  <code>tractor.move(Direction.Right)</code> and <code>tractor.work()</code> for
                  each section. Five sections complete a row. Use “Load next script” to finish the
                  field with a loop, then plant, grow and harvest.
                </p>
              </div>
              <div className="entry">
                <b>2. Deliver and reinvest</b>
                <p>
                  Six crates go into storage. Deliver them by day 3 to earn $800 and unlock carrots.
                  Supply different buyers to unlock land and crops. Each buyer pays once per pickup
                  window.
                </p>
              </div>
              <div className="entry">
                <b>3. Plan the shift</b>
                <p>
                  Start with {driveCommand}. To change tools, call tractor.park(),
                  tractor.attach(Attachment.Seeder) and {driveCommand} in that order. The A84 needs
                  8 minutes each way, 4 to hitch and 36 per pass. Each tractor starts at 06:00 with
                  60 L. Refills take 12 minutes. Shifts end at 18:00.
                </p>
              </div>
              <div className="entry">
                <b>4. Grow different crops</b>
                <p>
                  Wheat takes one night, carrots two and corn three. Water corn with the sprayer
                  before its third night. Dry crops wait for water. The shop sells irrigation,
                  sensors and wide implements.
                </p>
              </div>
              <div className="entry">
                <b>5. Automate your tractors</b>
                <p>
                  Load “Daily routine”, edit the crop, then save and assign it under Schedules. Each
                  morning the assigned tractors work their own fields. They share money and storage.
                  Choose Preview in Schedules to check up to seven mornings before you run them.
                  Select an action to inspect the tractors and stock at that point.
                </p>
              </div>
              <p>
                Drag to orbit, scroll to zoom, or use the map to check coverage. Press Ctrl or ⌘ +
                Enter to run or pause, and Ctrl or ⌘ + F inside the editor (or the search button
                above the script) to find and replace. Stop keeps completed sections. Five
                horizontal moves count as one of the 300 commands per run. Working immediately after
                a move is included.
              </p>
              <Button className="primary" onClick={() => show('examples')} disabled={running}>
                <FolderOpen /> Example scripts
              </Button>
            </>
          )}
          {modal === 'examples' && (
            <>
              <p>Load an example into {file}. Edit it before running or save it under Schedules.</p>
              {Object.entries(samples).map(([k, v]) => (
                <button key={k} className="example" disabled={running} onClick={() => replace(v)}>
                  <ScriptIcon language={language} />
                  {k}
                  <ChevronRight />
                </button>
              ))}
            </>
          )}
          {modal === 'settings' && (
            <>
              {saved ? (
                <div className="detail">
                  <Check />
                  {demo
                    ? 'Demo changes are temporary. Your saves stay untouched.'
                    : 'Saved in this browser'}
                </div>
              ) : (
                <>
                  {!notice && (
                    <div className="receipt warning" role="alert">
                      This tab could not save. Download a copy before leaving.
                    </div>
                  )}
                  <Button className="primary" onClick={recover}>
                    Download recovery copy
                  </Button>
                  <button
                    className="example"
                    onClick={() => {
                      if (persist()) report('Saved in this browser.')
                      else
                        report(
                          'Saving still failed. The slot may have changed in another tab.',
                          true,
                        )
                    }}
                  >
                    <RotateCw /> Retry save <ChevronRight />
                  </button>
                </>
              )}
              <div className="detail">
                <Monitor />
                GPU acceleration
                <span>{sim.acceleration ? graphicsLabels[sim.acceleration] : 'Checking…'}</span>
              </div>
              {sim.acceleration === 'software' && (
                <p>
                  Reduced 3D detail is active. For smoother playback, enable graphics acceleration
                  in your browser settings if available, then restart the browser.
                </p>
              )}
              {sim.acceleration === 'unknown' && (
                <p>
                  The browser did not identify the graphics processor. Detail adjusts automatically
                  during play.
                </p>
              )}
              {sim.fallback && <p>Using the row view because the 3D scene could not load.</p>}
              <button className="example" onClick={sim.toggleFollow}>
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
              <button className="example" disabled={running} onClick={exitFarm}>
                <FolderOpen />
                {demo ? 'Exit demo' : saved ? 'Manage save & exit' : 'Leave without saving'}
                <ChevronRight />
              </button>
              <button className="example" disabled={running} onClick={() => show('reset')}>
                <RotateCw />
                {demo ? 'Restart demo' : 'Reset farm'}
                <ChevronRight />
              </button>
              <p>
                {demo
                  ? 'Copy any scripts you want to keep before leaving.'
                  : 'Your scripts and farm stay in this browser.'}{' '}
                Asking Gemini sends your current field, editor and recent log to the server for
                diagnosis.
              </p>
            </>
          )}
          {modal === 'discard' && !demo && (
            <>
              <p>
                Changes in this tab will be lost. Go back to download a recovery copy or retry
                saving.
              </p>
              <Button className="primary" onClick={() => show('settings')}>
                Go back
              </Button>
              <button
                className="example"
                onClick={() => {
                  pending.current = null
                  onExit(null)
                }}
              >
                Leave without saving <ChevronRight />
              </button>
            </>
          )}
          {modal === 'restore' && (
            <>
              <p>
                Replace your draft with the original{' '}
                {demo ? 'delivery demo' : 'cultivation example'}? Your farm and saved scripts stay
                as they are.
              </p>
              <Button className="primary" onClick={() => replace(starter)}>
                Restore script
              </Button>
            </>
          )}
          {modal === 'reset' && (
            <>
              <p>
                {demo
                  ? 'Return to day 39 with the original scripts? This clears your demo changes.'
                  : 'Start again with six rows, $1,250 and the bakery order? This clears your progress, purchases, saved scripts and schedules in this slot.'}
              </p>
              <Button
                className="primary"
                onClick={() => {
                  if (props.slot === null) return props.onRestartDemo()
                  sim.commit(initial())
                  sim.choose(0)
                  setPrograms([])
                  openDraft({ language, code: starter })
                  sim.clearReport()
                  sim.setLogs(welcome)
                  sim.changeView(follow ? 'follow' : 'overview')
                }}
              >
                {demo ? 'Restart demo' : 'Reset farm'}
              </Button>
            </>
          )}
        </article>
      </dialog>
    </main>
  )

  return (
    <>
      {game}
      {!saved && (
        <div role="alert" className="save-error">
          Progress isn’t saving. Open Settings to download a recovery copy.
        </div>
      )}
      {shopping && (
        <Shop
          {...business}
          initialItem={panel === 'silo' ? 'silo' : undefined}
          choose={choose}
          back={() => show(null)}
          notice={notice}
          clearNotice={() => setNotice(undefined)}
        />
      )}
      {!ready && (
        <FarmLoading
          slot={slot ?? 'wheat'}
          name={save.name}
          status={
            !sim.sceneReady
              ? 'Loading the field…'
              : !editorReady
                ? 'Starting the editor…'
                : 'Finishing up…'
          }
        />
      )}
    </>
  )
}
