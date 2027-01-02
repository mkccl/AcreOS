import type { Farm as Save, Progress, SavedFarm, Slot } from '@/lib/saves'
import { accountChannel, type DeveloperAction } from '@/lib/account'
import { FarmAutosave, type FarmStore, type SaveStatus } from '@/lib/farmStore'
import { backupFilename, createBackup, recoveryBackup } from '@/lib/backups'
import { downloadBackup } from '@/components/start-menu/import-backup'
import './simulation.css'
import './operations.css'
import './farm-hud.css'
import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import {
  ArrowLeft,
  BookOpen,
  Bug,
  ChevronDown,
  ChevronRight,
  Check,
  Coins,
  Monitor,
  Volume2,
  VolumeX,
  Music,
  Crosshair,
  RotateCcw,
  Settings2,
  Snowflake,
  Sun,
  Sprout,
  CloudRain,
  Terminal,
  Trash2,
  FolderOpen,
  ArrowRight,
  MapPin,
  RotateCw,
  Copy,
  Truck,
  Route,
  Warehouse,
  Wheat,
  Store,
  CalendarClock,
  ListTree,
  Tractor,
  Factory,
  Save as SaveIcon,
} from 'lucide-react'
import { FarmLoading } from '@/components/start-menu/farm-loading'
import { Button } from '@/components/ui/button'
import { useCopy } from '@/lib/useCopy'
import { cn } from '@/lib/utils'
import { addEvents, DEFAULT_EVENTS, EVENT_BUYERS } from './events'
import { cashChange, clockTime, money, resetFarm, type Program } from './farm'
import { depotCapacity, estates, siteIndex } from './logistics'
import { activeOffer, canDeliver, capacity, deliver, stored, surplusPercent } from './market'
import { advise, mission, samplesFor, skipsRows } from './scripts'
import { languages, type Language } from './language'
import { editDraft, selectDraft, loadDraft, type EditorDrafts } from './drafts'
import { demoProgress } from './demo'
import { ScriptIcon } from './ScriptIcon'
import { RunBar, ScriptPane, runLabel, useRunKeys } from './ScriptPane'
import { Workspace } from './Workspace'
import { coach, coachAccess, CoachError, type CoachAccess } from './coach'
import { GeminiAccess } from './GeminiAccess'
import { coachReport } from './coachReport'
import { GameMenu } from './GameMenu'
import { Shop } from './Shop'
import { Tutorial } from './tutorial/Tutorial'
import { Contracts, Fields, Storage, type Trade } from './Business'
import { editFile, programLanguage } from './programLibrary'
import { NewScriptFile, ScriptFiles } from './ScriptFiles'
import { Programs } from './Programs'
import { Production } from './ProductionPanel'
import { Farms } from './Farms'
import type { ShopItem } from './shopScenes'
import { HarvesterGarage } from './HarvesterGarage'
import { MachineManager } from './MachineManager'
import { Operations } from './Operations'
import { FleetControls, NewFleetScript } from './FleetControls'
import { jobMachine, linkJob, type FleetTarget } from './fleetPrograms'
import { machines, visibleMachine } from './machines'
import { CropBook } from './CropBook'
import { NewSeasonDialog } from './NewSeasonDialog'
import { DeveloperTools } from './DeveloperTools'
import { calendar, type Crop } from './crops'
import { AdvanceDialog } from './AdvanceDialog'
import { FieldView } from './FieldView'
import { bundledCodeSize } from './prepare'
import { activeRules, codeLimit, formatRuleList, seasonNumber } from './seasons'
import { RunReportPanel } from './RunReportPanel'
import { RunPreview } from './RunPreview'
import { GameSharedScriptDialog, useSharedScriptHash } from './SharedScriptDialog'
import { unlocks, useSimulation, welcome, type RunResult } from './useSimulation'

const graphicsLabels = {
  unavailable: '3D unavailable',
  software: 'Software rendering',
  likely: 'Likely enabled',
  unknown: 'Unknown',
}
const titles = {
  gemini: 'Enable Gemini assistance',
  guide: 'Field guide',
  settings: 'Settings',
  developer: 'Developer tools',
  examples: 'Example scripts',
  reset: 'Reset farm?',
  discard: 'Leave without saving?',
  restore: 'Restore starter script?',
  fields: 'Fields & tractors',
  farms: 'Farms & logistics',
  contracts: 'Contracts',
  crops: 'Crop planner',
  fleet: 'Harvester garage',
  machines: 'Machines',
  operations: 'Operations',
  newFleetScript: 'New fleet script',
  production: 'Production',
  stock: 'Storage & market',
  programs: 'Scripts & schedules',
  newFile: 'New script file',
  report: 'Run report',
  preview: 'Script preview',
  newSeason: 'Start a new season',
}
type Menu = keyof typeof titles | 'tutorial' | null
const departments = [
  ['contracts', Truck, 'Contracts'],
  ['crops', Sprout, 'Crops'],
  ['fleet', Wheat, 'Fleet'],
  ['stock', Warehouse, 'Storage'],
  ['production', Factory, 'Production'],
  ['shop', Store, 'Shop'],
  ['programs', CalendarClock, 'Schedules'],
] as const
const management = [
  ['fields', MapPin, 'Fields'],
  ['machines', Tractor, 'Machines'],
  ['operations', ListTree, 'Operations'],
  ['farms', Route, 'Logistics'],
  ...departments,
] as const

function SeedLine({ seed }: { seed: string }) {
  const [label, copy] = useCopy(seed, 'Copy')
  return (
    <button className="example" onClick={copy}>
      <Sprout />
      Farm seed {seed}
      <span aria-live="polite">{label}</span>
    </button>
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
type GameProps =
  | {
      slot: Slot
      store: FarmStore
      save: Save
      tutorial?: boolean
      onExit: (latest: Save | null) => void
      onSwitchSave?: (next: SavedFarm) => void
    }
  | {
      slot: null
      save: { name: string; progress: Progress }
      onExit: () => void
      onRestartDemo: () => void
    }

export default function Game(props: GameProps) {
  const { slot, save, onExit } = props
  const demo = slot === null
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved')
  const [committing, setCommitting] = useState(false)
  const [autosave] = useState(() =>
    props.slot === null
      ? null
      : new FarmAutosave(props.store, props.slot, props.save, setSaveStatus),
  )
  const player = demo ? null : props.store.player
  const [developerLimits, setDeveloperLimits] = useState(
    player?.developer ? save.progress?.developerLimits : undefined,
  )
  const saveError = typeof saveStatus === 'object' ? saveStatus.error : null
  const savedMessage = player ? 'Saved to ' + player.email : 'Saved in this browser'
  const progress = save.progress
  const app = useRef<HTMLElement>(null)
  const [editorReady, setEditorReady] = useState(false)
  const editorMounted = useCallback(() => setEditorReady(true), [])
  const [ready, setReady] = useState(false)
  const sim = useSimulation(
    progress,
    ready,
    demo ? 'demo' : 'farm',
    demo ? undefined : save.seed,
    demo ? undefined : save.events,
    pickOnMap,
  )
  const { farm, field, fieldId, running, mode, speed, logs, append } = sim
  const closeUp = !sim.overview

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
    code: progress?.code ?? samplesFor('python')['First row'],
    backup: progress?.backup,
    loadedScript: progress?.loadedScript,
    otherDrafts: progress?.otherDrafts,
  }))
  const [programs, setPrograms] = useState<Program[]>(progress?.programs ?? [])
  const saveFileButton = useRef<HTMLButtonElement>(null)
  const [activeFile, setActiveFile] = useState(progress?.activeFile)
  const active = programs.find((p) => p.name === activeFile)
  const roster = useMemo(() => machines(farm), [farm])
  const [pickedId, setPickedId] = useState(progress?.machineId)
  const selectedMachine =
    active?.role === 'machine' ? jobMachine(roster, active, fieldId, pickedId) : undefined
  const machineId = selectedMachine?.id
  const clockMachine = visibleMachine(roster, sim.focusedId, fieldId)
  const [creating, setCreating] = useState<{ target: FleetTarget; rotation: boolean; back: Menu }>()
  const [previewParent, setPreviewParent] = useState<'programs' | 'operations'>('programs')
  const language = active ? programLanguage(active) : (editor.language ?? 'python')
  const code = active ? (active.draft ?? active.code) : editor.code
  const { backup, loadedScript } = editor
  const loadedCode = useRef(loadedScript ? editor.code : undefined)
  const file = active?.name ?? languages[language].file
  const driveCommand =
    language === 'typescript' ? 'tractor.driveToField()' : 'tractor.drive_to_field()'
  const samples = samplesFor(language)
  const [demoBase] = useState(() => (demo ? demoProgress() : undefined))
  const starter = demo
    ? ((demoBase?.language === language
        ? demoBase.code
        : demoBase?.otherDrafts?.[language]?.code) ?? samples['First row'])
    : samples['First row']
  const [wide, setWide] = useState(false)
  const [dispatching, setDispatching] = useState(false)
  const [expandPlayback, setExpandPlayback] = useState(false)
  // Morning routines keep the editor unlocked. Previews and breakpoints need the full workspace.
  const playing = running && mode !== 'loading' && !sim.automatic && !sim.preview && !sim.snapshot
  const openField = playing && expandPlayback && !wide
  const lines = useMemo(() => (openField ? code.split('\n') : []), [openField, code])
  const activity = sim.activities.find((a) => a.step.field === fieldId) ?? sim.activities[0]
  const line = dispatching ? 0 : sim.line
  useEffect(() => {
    if (sim.snapshot) {
      setWide(false)
      setExpandPlayback(false)
    }
  }, [sim.snapshot])
  const [panel, setPanel] = useState<Menu | 'shop' | 'silo' | 'advance'>(
    !demo && props.tutorial ? 'tutorial' : null,
  )
  const [shopItem, setShopItem] = useState<ShopItem>()
  const shopping = panel === 'shop' || panel === 'silo'
  const menu = shopping || !ready ? null : panel
  const shopTrigger = useRef<HTMLButtonElement>(null)
  const [selectedCrop, setSelectedCrop] = useState<Crop>()
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>()
  const [reference, setReference] = useState(false)
  const [assistant, setAssistant] = useState(false)
  const [gate, setGate] = useState<CoachAccess>()
  const [coachSession, setCoachSession] = useState<string | null>()
  const [checking, setChecking] = useState(false)
  const [coachMessage, setCoachMessage] = useState('')
  const [answer, setAnswer] = useState<{
    note: string
    code: string
    label: string
    source: string
  }>()
  const [thinking, setThinking] = useState(false)
  const [err, setErr] = useState('')
  const [finished, setFinished] = useState(false)
  const [missed, setMissed] = useState(false)
  const [pendingAdvance, setPendingAdvance] = useState<number | 'step' | 'all' | 'tomorrow'>(
    'tomorrow',
  )
  const [previewDays, setPreviewDays] = useState(0)
  const wasSchedulePreview = useRef(false)
  const schedulePreview = menu === 'preview' && previewDays > 0
  const shared = useSharedScriptHash()
  const logArea = useRef<HTMLDivElement>(null)
  const menuContent = useRef<HTMLElement>(null)
  const request = useRef(0)
  useEffect(
    () => () => {
      request.current++
    },
    [],
  )
  const objective = mission(farm, fieldId, language)
  const offer = activeOffer(farm)
  const { sound } = sim
  const saveTimer = useRef<number | undefined>(undefined)

  function persist() {
    window.clearTimeout(saveTimer.current)
    return autosave?.flush()
  }

  useEffect(() => {
    if (!autosave) return
    const last = autosave.pending ?? autosave.latest.progress
    autosave.pending = {
      farm,
      fieldId,
      ...editor,
      programs,
      activeFile,
      machineId,
      speed,
      follow: closeUp,
      developerLimits,
    }
    // Keep completed passes and management actions durable. Coalesce editor keystrokes only.
    if (
      last?.farm === farm &&
      last.fieldId === fieldId &&
      last.activeFile === activeFile &&
      last.machineId === machineId &&
      last.language === editor.language &&
      (active
        ? active.draft !== undefined &&
          last.programs?.find((p) => p.name === activeFile)?.draft !== active.draft
        : !loadedScript && last.programs === programs) &&
      last.backup === backup &&
      last.speed === speed &&
      last.follow === closeUp
    ) {
      window.clearTimeout(saveTimer.current)
      if (player) setSaveStatus('saving')
      saveTimer.current = window.setTimeout(persist, 350)
    } else void persist()
  }, [
    autosave,
    farm,
    fieldId,
    editor,
    programs,
    activeFile,
    machineId,
    speed,
    closeUp,
    developerLimits,
  ])
  useEffect(() => {
    if (!autosave) return
    function flush() {
      if (autosave?.pending) void persist()
    }
    function onVisibilityChange() {
      if (document.hidden) flush()
    }
    function beforeLeave(event: BeforeUnloadEvent) {
      flush()
      // Guest writes finish synchronously. An unconfirmed upload still needs this tab.
      if (autosave?.pending) {
        event.preventDefault()
        event.returnValue = true
      }
    }
    window.addEventListener('beforeunload', beforeLeave)
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.removeEventListener('beforeunload', beforeLeave)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      flush()
    }
  }, [autosave])
  useEffect(() => {
    if (!player || !autosave || typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel(accountChannel)
    channel.onmessage = async () => {
      // A sign-out in another tab closes a clean farm. Keep any unsaved
      // progress available for a recovery download if the session has ended.
      if (await autosave.flush()) onExit(null)
    }
    return () => channel.close()
  }, [player, autosave, onExit])
  useEffect(() => {
    if (logArea.current) logArea.current.scrollTop = logArea.current.scrollHeight
  }, [logs, assistant, finished, backup, openField, wide])
  useEffect(() => {
    if (menu === 'programs' && wasSchedulePreview.current)
      menuContent.current?.querySelector<HTMLElement>('[aria-label="Preview schedule"]')?.focus()
    wasSchedulePreview.current = schedulePreview
  }, [menu, schedulePreview])

  function show(next: typeof panel, item?: ShopItem) {
    setShopItem(item)
    if (checking && next !== 'gemini') clearReply()
    if ((menu === 'preview' || sim.preview) && running) sim.stop(true)
    if (next !== 'crops') setSelectedCrop(undefined)
    setNotice(undefined)
    setPanel(next)
  }
  function report(text: string, error = false) {
    setNotice({ text, error })
    append(text, error ? 'error' : 'success')
    if (menuContent.current) menuContent.current.scrollTop = 0
  }
  async function developerAction(action: DeveloperAction, message: string) {
    if (!player?.developer || !autosave || running || committing) return
    setCommitting(true)
    setNotice(undefined)
    try {
      const next = await autosave.developerAction(action)
      if (!app.current) return
      if (
        props.slot &&
        (action === 'restore' ||
          action === 'reset' ||
          (typeof action === 'object' && 'preset' in action))
      ) {
        // Recreate the editor, schedules, camera and simulation from the same revision.
        if (props.onSwitchSave) props.onSwitchSave({ slot: props.slot, farm: autosave.latest })
        else onExit(autosave.latest)
        return
      }
      setDeveloperLimits(autosave.latest.progress?.developerLimits)
      sim.commit(next)
      sim.clearReport()
      invalidateHint()
      report(message)
    } catch (e) {
      report((e as Error).message, true)
    } finally {
      setCommitting(false)
    }
  }
  async function exitFarm() {
    if (demo) return onExit()
    if (saveError) return show('discard')
    setCommitting(true)
    if (autosave && (await persist())) onExit(autosave.latest)
    else report('This tab could not save. Your changes are still here.', true)
    setCommitting(false)
  }
  async function backupFinishedFarm() {
    if (props.slot === null || !autosave) return false
    if (!(await persist())) {
      report('This tab could not save. Download a recovery copy from Settings first.', true)
      return false
    }
    try {
      downloadBackup(
        createBackup(props.slot, autosave.latest, props.store.read),
        backupFilename(autosave.latest),
      )
      return true
    } catch (e) {
      report((e as Error).message, true)
      return false
    }
  }
  async function startNewSeason(targetSlot: Slot, nextSave: Save) {
    if (props.slot === null || !autosave) return
    setCommitting(true)
    try {
      if (!(await persist())) {
        throw new Error('This tab could not save. Resolve the save conflict in Settings first.')
      }
      await props.store.write(targetSlot, targetSlot === slot ? autosave.latest : null, nextSave)
      // Another tab may have signed out and closed this game during the save.
      if (!app.current) return
      if (props.onSwitchSave) props.onSwitchSave({ slot: targetSlot, farm: nextSave })
      else onExit(nextSave)
    } finally {
      setCommitting(false)
    }
  }
  function recover() {
    if (!autosave?.pending) return
    try {
      const copy = { ...autosave.latest, progress: autosave.pending }
      downloadBackup(recoveryBackup(copy), 'recovery-' + backupFilename(copy))
      report('Recovery download started. Use Import backup to restore it to an empty slot.')
    } catch (e) {
      report((e as Error).message, true)
    }
  }
  function cancelCoachRequest() {
    request.current++
    setChecking(false)
    setThinking(false)
  }
  function clearReply() {
    cancelCoachRequest()
    setAnswer(undefined)
    setCoachMessage('')
  }
  function invalidateHint() {
    clearReply()
    setErr('')
    setMissed(false)
    sim.setLine(0)
  }
  const trade: Trade = (change, message) => {
    if (running) return
    try {
      const next = change(farm)
      sim.commit(next)
      const location = machineId && machines(next).find((m) => m.id === machineId)?.fieldId
      if (typeof location === 'number' && location !== fieldId) sim.choose(location)
      if (next.served.length > farm.served.length) sound.play('achievement')
      const reward = unlocks(farm, next)
      report(message + (reward ? ' · ' + reward : ''))
      invalidateHint()
      setFinished(true)
    } catch (e) {
      report((e as Error).message, true)
    }
  }
  const edit = useCallback(
    (value: string) => {
      // Keep finished advice readable while the player types a fix.
      cancelCoachRequest()
      if (activeFile) {
        setPrograms((current) => editFile(current, activeFile, value))
        return
      }
      const source = loadedCode.current
      setEditor((current) => editDraft(current, value, source))
    },
    [activeFile],
  )
  function scratchDraft(target: Language) {
    const example =
      code === starter ? samplesFor(target)['First row'] : mission(farm, fieldId, target).code
    return selectDraft(editor, target, example)
  }
  function openFile(name?: string, unitId?: string, files = programs, at = fieldId) {
    invalidateHint()
    const file = files.find((p) => p.name === name)
    if (file && !file.role && !farm.workspace) return
    if (file?.role === 'field' && file.fields.length && !file.fields.includes(at))
      at = file.fields[0]
    if (file?.role === 'machine') {
      const unit = jobMachine(roster, file, at, unitId ?? pickedId)
      setPickedId(unit?.id)
      sim.choose(unit?.fieldId ?? at)
      sim.focusMachine(unit?.id)
      if (unit) sim.changeView('follow')
    } else {
      setPickedId(undefined)
      sim.focusMachine()
      if (fieldId !== at) sim.choose(at)
      if (file?.role) sim.changeView('overview')
    }
    setActiveFile(name)
    setWide(false)
    setReference(false)
    show(null)
    setAssistant(false)
    setFinished(false)
  }

  function newFleetScript(target: FleetTarget, rotation = false) {
    if (running) return
    setCreating({
      target,
      rotation,
      back: menu === 'machines' || menu === 'operations' ? menu : null,
    })
    show('newFleetScript')
  }

  function linkedJob(id: string) {
    return active?.machines?.includes(id) ? active : programs.find((p) => p.machines?.includes(id))
  }
  function pickOnMap(id: string) {
    // The camera is already tracking the tapped model. Keep the current
    // zoom and editor open while playback or a grid inspection is in progress.
    sim.focusMachine(id)
    if (running) return
    const job = linkedJob(id)
    if (!job) {
      if (active?.role === 'machine') {
        invalidateHint()
        setActiveFile(undefined)
        setPickedId(undefined)
      }
      const machine = roster.find((m) => m.id === id)
      if (machine) append(machine.name + ' · Choose Machines to create or link a script.', 'sub')
      return
    }
    invalidateHint()
    setReference(false)
    setAssistant(false)
    setPickedId(id)
    setActiveFile(job.name)
  }
  function pickMachine(id: string) {
    const job = linkedJob(id)
    if (job) openFile(job.name, id)
    else newFleetScript({ role: 'machine', machineId: id })
  }
  function switchTarget(target?: FleetTarget) {
    if (!target) return openFile()
    if (target.role === 'machine') return pickMachine(target.machineId)
    const plans = programs.filter((p) => p.role === target.role)
    const plan =
      plans.find((p) =>
        target.role === 'field' ? p.fields.includes(target.fieldId) : p.enabled,
      ) ?? plans.find((p) => !p.fields.length)
    if (plan) openFile(plan.name)
    else
      newFleetScript(target, target.role === 'field' && !programs.some((p) => p.role === 'machine'))
  }

  function savePrograms(next: Program[], message: string, renamed?: string) {
    setPrograms(next)
    if (activeFile && !next.some((p) => p.name === activeFile)) {
      setActiveFile(renamed)
      invalidateHint()
    }
    report(message)
  }

  function openDraft(next: EditorDrafts, showReference = false) {
    openFile()
    loadedCode.current = next.loadedScript ? next.code : undefined
    setEditor(next)
    setReference(showReference)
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
    if (
      worked.length &&
      steps.every((s) => !s.vehicle && !s.program && s.kind !== 'wait' && s.kind !== 'buy')
    ) {
      const prior = mission(before, source, language).stage
      const rows = after.fields[source].rows
      const gaps = rows.flatMap((r, i) =>
        r.state === prior && before.fields[source].rows[i].state === prior ? [i + 1] : [],
      )
      if (gaps.length > 0 && gaps.length < rows.length && skipsRows(code, language)) {
        setMissed(true)
        append('Unfinished rows · ' + gaps.join(', '), 'error')
        return
      }
    }
    const deliveries = after.deliveries - before.deliveries
    if (days > 7) {
      append(
        after.day -
          before.day +
          ' mornings · ' +
          deliveries +
          ' deliveries · Cash ' +
          cashChange(after.balance - before.balance) +
          (after.missed > before.missed ? ' · Missed a deadline' : ''),
        after.missed > before.missed ? 'error' : 'success',
      )
      return
    }
    if (deliveries) {
      const receipt = steps.filter((s) => s.kind === 'deliver' || s.kind === 'rush').at(-1)
      append(
        (receipt?.message ?? 'Order delivered') + ' · Balance ' + money(after.balance),
        'success',
      )
    } else if (after.missed > before.missed)
      append('Order missed. Your stock is safe. Choose another buyer.', 'error')
    else if (canDeliver(after))
      append('Order ready · Deliver to ' + activeOffer(after)?.name, 'success')
    else if (siteIndex(source) >= 0 && after.harvests > before.harvests) {
      const site = siteIndex(source)
      const depot = after.depots[site]
      append(
        estates[site].name +
          ' depot · ' +
          stored(depot) +
          ' / ' +
          depotCapacity +
          ' crates. Collect in Farms & logistics.',
        'success',
      )
    } else if (stored(after) === capacity(after))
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
    if (!days && active?.role === 'machine' && !machineId) {
      show('machines')
      report('Link “' + active.name + '” to a machine before running it.', true)
      return
    }
    if (!days && selectedMachine) {
      if (selectedMachine.kind === 'tractor' && selectedMachine.fieldId !== fieldId)
        sim.choose(selectedMachine.fieldId)
      if (sim.focusedId !== selectedMachine.id) sim.focusMachine(selectedMachine.id)
    }
    if (
      !active?.role &&
      !inspect &&
      !days &&
      code === samples.Grow &&
      farm.contract?.due === farm.day
    ) {
      advance(1)
      return
    }
    invalidateHint()
    setAssistant(false)
    if (!days) setReference(false)
    if (!inspect) setFinished(false)
    setExpandPlayback(false)
    setPreviewDays(inspect ? days : 0)
    if (inspect && days) setPreviewParent(menu === 'operations' ? 'operations' : 'programs')
    show(inspect ? 'preview' : null)
    if (autosave?.pending) void persist()
    setDispatching(false)
    sim.run(
      code,
      language,
      programs,
      days,
      complete,
      setErr,
      inspect,
      activeFile,
      developerLimits,
      machineId,
    )
  }
  function dispatch(source: string) {
    if (running || !ready) return
    invalidateHint()
    setFinished(false)
    show(null)
    setExpandPlayback(false)
    setDispatching(true)
    sim.run(source, language, [], 0, complete, setErr, false, 'Harvester dispatch', developerLimits)
  }
  function playPreview(single: boolean) {
    if (!sim.preview?.length) return
    if (schedulePreview && farm.contract?.due === farm.day) {
      setPendingAdvance(single ? 'step' : 'all')
      setPanel('advance')
      return
    }
    // Keep the worker's original plan. Leaving the preview discards it.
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
    if (!running && selectedMachine?.kind === 'tractor') {
      const unit = roster.find((m) => m.fieldId === id && active?.machines?.includes(m.id))
      const plan = programs.find((p) => p.role === 'field' && p.fields.includes(id))
      if (!unit) setActiveFile(plan?.name)
      setPickedId(unit?.id)
      sim.focusMachine(unit?.id)
    } else if (!running && active?.role === 'field') {
      const plan = programs.find((p) => p.role === 'field' && p.fields.includes(id))
      if (plan || active.fields.length) setActiveFile(plan?.name)
    }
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
    } else if (objective.action) show(objective.action, objective.machine)
    else if (code === objective.code) run()
    else replace(objective.code)
  }
  useEffect(() => {
    if (shopping) return () => shopTrigger.current?.focus()
  }, [shopping])
  function showWorkspace() {
    setWide(false)
    setExpandPlayback(false)
  }
  useRunKeys(!ready || shopping || !!menu || !!shared.incoming, run, showWorkspace)
  function localHint() {
    return { ...advise(farm, code, err, fieldId, language), label: 'Local hint', source: code }
  }

  // Opening the tab checks access only. Capture and send the field exclusively
  // on a diagnosis request from a confirmed account.
  async function openCoach(diagnose: boolean) {
    if (running) return
    setAssistant(true)
    if (checking || thinking) return
    const local = localHint()
    if (!answer || diagnose) setAnswer(local)
    setChecking(true)
    setCoachMessage('')
    const id = ++request.current
    try {
      const access = await coachAccess(player?.session ?? coachSession ?? undefined)
      if (request.current !== id) return
      if (!access) {
        setCoachSession(null)
        setAnswer(local)
        setCoachMessage('Live Gemini assistance is off.')
        return
      }
      if (!access.player || !access.confirmed) {
        setAnswer(local)
        setCoachSession(undefined)
        // Once dismissed, leave local hints accessible until the player requests live help.
        if (diagnose || !gate) {
          setGate(access)
          show('gemini')
        }
        return
      }
      const session = access.player.session
      setCoachSession(session)
      if (!diagnose) return
      setChecking(false)
      setThinking(true)
      setAnswer(undefined)
      const reply = await coach(session, {
        language,
        code,
        image: sim.capture(),
        report: coachReport(farm, field, err, logs),
      })
      if (request.current === id) setAnswer({ ...reply, label: 'Gemini', source: code })
    } catch (error) {
      if (request.current !== id) return
      setCoachSession(undefined)
      setAnswer(local)
      setCoachMessage(
        error instanceof CoachError
          ? error.status === 401 && player
            ? 'Your sign-in changed. Back up unsaved changes, then reload and sign in again.'
            : error.message
          : 'Gemini is unavailable.',
      )
    } finally {
      if (request.current === id) {
        setChecking(false)
        setThinking(false)
      }
    }
  }

  const navigation = objective.action || objective.target !== undefined
  const firstPreview = demo && farm === progress?.farm && code === starter
  const nextLabel = firstPreview
    ? 'Preview delivery'
    : navigation
      ? objective.title
      : (code === objective.code ? 'Run · ' : 'Load · ') + objective.title
  const weather = calendar(farm.day, farm.seed)
  const compactMax = codeLimit(farm, language)
  const tokenBudget =
    compactMax !== null
      ? { used: bundledCodeSize(code, language, programs), limit: compactMax }
      : undefined
  const activeSeason = seasonNumber(farm)
  const seasonRules = activeRules(farm)
  const business = { farm, field, busy: running, trade, open: show }
  const managementPage = management.some(([key]) => key === menu)
  const parentMenu = schedulePreview
    ? previewParent
    : menu === 'newFleetScript'
      ? (creating?.back ?? null)
      : menu === 'reset' || menu === 'discard' || menu === 'developer'
        ? 'settings'
        : menu === 'newSeason'
          ? 'contracts'
          : null
  const game = (
    <main
      ref={app}
      inert={!ready || shopping}
      className={cn('app farmHud', wide && 'wide', openField && 'openField', shopping && 'away')}
    >
      <FieldView
        status={
          <header className="farmStatus">
            {demo ? (
              <button className="exitDemo glass" onClick={onExit} title="Return to the main menu">
                <ArrowLeft size={16} /> Exit demo
              </button>
            ) : (
              <div className="brand">
                <img src="/menu/acreos.svg" alt="AcreOS" />
              </div>
            )}
            <button
              className="place glass"
              title="Fields and tractors"
              onClick={() => show('fields')}
            >
              <img src="/menu/sprout.svg" alt="" width="26" />
              <span>{save.name}</span>
              <ChevronDown size={14} />
            </button>
            <div className="readings glass">
              <button
                className="stat clock"
                title={
                  weather.season +
                  ' · ' +
                  (weather.rain ? 'Rain' : 'Dry') +
                  ' tonight · Shift ends at 18:00'
                }
                onClick={() => show('fields')}
              >
                {weather.rain ? <CloudRain size={18} /> : <Sun className="yellow" size={18} />}
                <span>Day {farm.day}</span>
                <time ref={sim.clock}>{clockTime(clockMachine?.minutes ?? field.minutes)}</time>
              </button>
              <button className="stat cash" title="Equipment shop" onClick={() => show('shop')}>
                <Coins className="yellow" size={17} />
                {money(farm.balance)}
              </button>
            </div>
            <button
              className="guide glass"
              title="Field guide"
              aria-label="Field guide"
              onClick={() => show('guide')}
            >
              <BookOpen size={17} />
            </button>
            <button
              className="icon glass"
              aria-label="Settings"
              title="Settings"
              onClick={() => show('settings')}
            >
              <Settings2 />
            </button>
          </header>
        }
        navigation={
          <nav className="farmNav" aria-label="Farm management">
            {departments.map(([key, , text]) => (
              <button
                key={key}
                ref={key === 'shop' ? shopTrigger : undefined}
                onClick={() => show(key)}
                aria-label={text}
                aria-description={key === 'stock' ? `${stored(farm)} stored` : undefined}
              >
                <img src={`/menu/${key}.png`} alt="" />
                <span className="farmNavLabel">
                  <span>
                    {text}
                    {key === 'stock' && ` ${stored(farm)}`}
                  </span>
                </span>
                {((key === 'contracts' && canDeliver(farm)) ||
                  (key === 'programs' &&
                    (programs.some((p) => p.fields.length || p.enabled) ||
                      farm.ownedHarvesters.some(
                        (k) => farm.fleet?.[k]?.morning !== undefined,
                      )))) && <i />}
              </button>
            ))}
          </nav>
        }
        sim={sim}
        manageMachines={() => show('machines')}
        wide={wide}
        setWide={(next) => (next ? setWide(true) : showWorkspace())}
        playback={
          playing && !wide ? { openField, toggle: () => setExpandPlayback(!openField) } : undefined
        }
        action={runLabel(sim.mode)}
        run={() => run()}
        next={firstPreview ? () => run(0, true) : next}
        nextLabel={nextLabel}
        choose={choose}
        advance={() => {
          setPendingAdvance('tomorrow')
          show('advance')
        }}
        open={show}
      />
      <Workspace>
        <ScriptPane
          sim={sim}
          language={language}
          code={code}
          filename={activeFile}
          machineId={machineId}
          programs={programs}
          openFile={farm.workspace || programs.some((p) => p.role) ? openFile : undefined}
          choose={choose}
          run={() => run()}
          preview={() => run(0, true)}
          save={() => {
            if (running) return
            if (active) saveFileButton.current?.click()
            else show('programs')
          }}
          helpers={
            farm.workspace || active?.role
              ? programs
                  .filter((p) => p.helper && p !== active && programLanguage(p) === language)
                  .map((p) => p.name)
              : undefined
          }
          fileBar={
            <>
              <FleetControls
                roster={roster}
                field={field}
                active={active}
                selected={selectedMachine}
                running={running}
                choose={switchTarget}
                manage={() => show('machines')}
                operations={() => show('operations')}
                create={newFleetScript}
              />
              {(farm.workspace || active?.role) && (
                <ScriptFiles
                  saveRef={saveFileButton}
                  farm={farm}
                  programs={
                    !active?.role
                      ? programs
                      : programs.filter(
                          (p) =>
                            p === active ||
                            (p.role === active.role &&
                              (p.role !== 'machine' ||
                                (machineId && p.machines?.includes(machineId)))),
                        )
                  }
                  active={active}
                  language={language}
                  locked={running && !sim.automatic}
                  busy={running}
                  open={(name, scratch) =>
                    scratch ? openDraft(scratchDraft(scratch)) : openFile(name)
                  }
                  newFile={farm.workspace && !active?.role ? () => show('newFile') : undefined}
                  update={(file) => {
                    setPrograms(programs.map((p) => (p === active ? file : p)))
                    invalidateHint()
                    append(
                      file.name + (file.code === active?.code ? ' reverted' : ' saved'),
                      'success',
                    )
                  }}
                />
              )}
            </>
          }
          change={edit}
          onReady={editorMounted}
          reference={reference}
          setReference={setReference}
          switchLanguage={(next) => openDraft(scratchDraft(next), reference)}
          share={{
            name: activeFile,
            onStatus: (text, error) => append(text, error ? 'error' : 'success'),
          }}
          tokenBudget={tokenBudget}
        >
          <button
            title="Save and schedule script"
            aria-label="Save and schedule script"
            disabled={running}
            className="icon"
            onClick={() => show('programs')}
          >
            {farm.workspace ? <CalendarClock /> : <SaveIcon />}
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
        </ScriptPane>
        {openField && (
          <button
            className="nowPlaying"
            title="Show script and console (Esc)"
            onClick={() => {
              setExpandPlayback(false)
              app.current?.querySelector<HTMLButtonElement>('.runbar .run')?.focus()
            }}
          >
            <span>
              <strong>
                {activity?.step.program ?? (dispatching ? 'Harvester dispatch' : file)}
              </strong>
              {line > 0 && <small>Line {line}</small>}
              <span>Show script</span>
            </span>
            <code>{lines[line - 1]?.trim() || activity?.step.message || runLabel(mode)}</code>
          </button>
        )}
        <RunBar
          sim={sim}
          runText={
            active?.role === 'machine'
              ? 'Run job'
              : active?.role === 'field'
                ? 'Run field'
                : active?.role === 'farm'
                  ? 'Run farm'
                  : undefined
          }
          previewing={menu === 'preview'}
          canStep={!sim.automatic || previewDays > 0}
          run={() => run()}
          preview={() => run(0, true)}
        />
        <div className="bottom">
          <nav className="tabs consoleTabs">
            <button
              aria-pressed={!assistant}
              onClick={() => {
                if (checking) clearReply()
                setAssistant(false)
              }}
            >
              <Terminal />
              Console
            </button>
            <button
              aria-pressed={assistant}
              disabled={running}
              onClick={() => void openCoach(false)}
            >
              <Star />
              Gemini
            </button>
            {sim.report && !running && (
              <button className="reportLink" onClick={() => show('report')}>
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
                  clearReply()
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
              <div className="reply" aria-live="polite">
                {thinking ? (
                  <p>Checking your code and field…</p>
                ) : answer ? (
                  <>
                    <strong>{answer.label}</strong>
                    {coachMessage && <p>{coachMessage}</p>}
                    <p>{answer.note}</p>
                    <pre>{answer.code}</pre>
                    {answer.source === code ? (
                      <button
                        disabled={running}
                        className="link"
                        onClick={() => replace(answer.code)}
                      >
                        <Copy />
                        Use this script
                      </button>
                    ) : (
                      <p>
                        Your script has changed since this hint. Request a new hint to update it.
                      </p>
                    )}
                  </>
                ) : (
                  <p>Select a hint for your current field and script.</p>
                )}
              </div>
              <div className="coachAction">
                {coachSession !== null && (
                  <button
                    className="link"
                    disabled={thinking || running || checking}
                    onClick={() => void openCoach(true)}
                  >
                    <Star />
                    {checking ? 'Checking access…' : 'Diagnose with Gemini'}
                  </button>
                )}
                <button
                  className="link"
                  disabled={running}
                  onClick={() => {
                    clearReply()
                    setAnswer(localHint())
                  }}
                >
                  Local hint
                </button>
              </div>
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
                  disabled={checking || thinking}
                  onClick={() => void openCoach(coachSession !== null)}
                >
                  <Star />
                  {coachSession === null ? 'Show local hint' : 'Diagnose with Gemini'}
                </button>
              )}
              {!running && !active && backup !== undefined && backup !== code && (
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
      </Workspace>
      {menu === 'tutorial' && <Tutorial language={language} close={() => show(null)} />}
      {menu && menu !== 'advance' && menu !== 'tutorial' && (
        <GameMenu
          contentRef={menuContent}
          title={
            schedulePreview
              ? 'Schedule preview'
              : demo && menu === 'reset'
                ? 'Restart demo?'
                : titles[menu]
          }
          className={cn(
            (managementPage ||
              menu === 'developer' ||
              menu === 'newFile' ||
              menu === 'newSeason' ||
              menu === 'newFleetScript') &&
              'operationsMenu',
            menu === 'preview' && 'previewMenu',
          )}
          busy={committing}
          back={() => show(parentMenu)}
          backLabel={parentMenu ? 'Back' : 'Back to farm'}
          context={
            managementPage && (
              <span className="menuBalance">
                <Coins size={18} /> {money(farm.balance)}
              </span>
            )
          }
          navigation={
            managementPage && (
              <nav className="menuNav" aria-label="Farm management" inert={committing}>
                {management.map(([key, Icon, text]) => (
                  <button
                    key={key}
                    aria-current={key === menu ? 'page' : undefined}
                    onClick={() => show(key)}
                  >
                    <Icon /> {text}
                  </button>
                ))}
              </nav>
            )
          }
        >
          {notice && (
            <div
              role={notice.error ? 'alert' : 'status'}
              className={cn('receipt', notice.error && 'warning')}
            >
              {notice.text}
            </div>
          )}
          {menu === 'gemini' && gate && (
            <GeminiAccess
              initial={gate}
              localFarm={!demo && !player}
              onReady={(session) => {
                setCoachSession(session)
                setCoachMessage('Gemini is ready. Select Diagnose with Gemini to share this run.')
                show(null)
              }}
              onCancel={() => show(null)}
            />
          )}
          {menu === 'report' && sim.report && <RunReportPanel report={sim.report} />}
          {menu === 'preview' && (
            <RunPreview
              farm={farm}
              fieldId={fieldId}
              clips={sim.preview}
              error={err}
              mornings={previewDays}
              play={playPreview}
              backLabel={
                schedulePreview && previewParent === 'operations' ? 'Back to Operations' : undefined
              }
              close={() => show(schedulePreview ? previewParent : null)}
            />
          )}
          {menu === 'contracts' && (
            <Contracts
              {...business}
              onStartSeason={!demo && !running ? () => show('newSeason') : undefined}
            />
          )}
          {menu === 'newSeason' && props.slot !== null && autosave && (
            <NewSeasonDialog
              slot={props.slot}
              store={props.store}
              save={autosave.latest}
              progress={{
                farm,
                fieldId,
                ...editor,
                programs,
                activeFile,
                machineId,
                speed,
                follow: closeUp,
              }}
              busy={running}
              onCancel={() => show('contracts')}
              onBackup={backupFinishedFarm}
              onStart={startNewSeason}
            />
          )}
          {menu === 'newFleetScript' && creating && (
            <NewFleetScript
              farm={farm}
              programs={programs}
              language={language}
              code={code}
              target={creating.target}
              rotation={creating.rotation}
              create={(next, name) => {
                const target = creating.target
                setPrograms(next)
                if (target.role === 'machine') openFile(name, target.machineId, next)
                else openFile(name, undefined, next, target.fieldId)
                append(name + ' saved · Preview or run it on the current farm.', 'success')
              }}
            />
          )}
          {menu === 'machines' && (
            <MachineManager
              {...business}
              programs={programs}
              selectedId={sim.focusedId ?? machineId}
              select={pickMachine}
              openFile={openFile}
              create={(id) => newFleetScript({ role: 'machine', machineId: id })}
              assign={(name, id, enabled) => {
                const next = linkJob(farm, programs, name, id, enabled)
                savePrograms(next, name + (enabled ? ' linked' : ' unlinked'))
                if (name === activeFile && enabled && !machineId) {
                  setPickedId(id)
                  sim.focusMachine(id)
                } else if (name === activeFile && id === machineId && !enabled) {
                  setActiveFile(undefined)
                  setPickedId(undefined)
                  sim.focusMachine()
                }
              }}
            />
          )}
          {menu === 'operations' && (
            <>
              {!programs.some((p) => p.role === 'field') && (
                <div className="rotationStart">
                  <button
                    className="primary"
                    disabled={running}
                    onClick={() => newFleetScript({ role: 'field', fieldId }, true)}
                  >
                    <Wheat size={18} /> Set up wheat rotation
                  </button>
                  <small>
                    Get a working plan for {field.name} with four editable machine scripts.
                  </small>
                </div>
              )}
              <Operations
                {...business}
                programs={programs}
                save={savePrograms}
                create={(role, id) => newFleetScript({ role, fieldId: id })}
                openFile={(name, id, unit) => openFile(name, unit, programs, id)}
                run={() => advance(1)}
                preview={() => run(1, true)}
                clips={sim.lastClips}
                activities={sim.activities}
              />
            </>
          )}
          {menu === 'fleet' && (
            <HarvesterGarage
              {...business}
              initial={shopItem}
              choose={choose}
              dispatch={dispatch}
              language={language}
              load={replace}
              programs={programs}
              manage={(id) => {
                sim.focusMachine(id)
                show('machines')
              }}
            />
          )}
          {menu === 'crops' && (
            <CropBook {...business} initialCrop={selectedCrop} language={language} load={replace} />
          )}
          {menu === 'production' && (
            <Production
              {...business}
              language={language}
              load={replace}
              grow={(crop) => {
                setSelectedCrop(crop)
                show('crops')
              }}
            />
          )}
          {menu === 'farms' && (
            <Farms
              {...business}
              programs={programs}
              choose={(id) => {
                choose(id)
                show(null)
              }}
            />
          )}
          {menu === 'stock' && <Storage {...business} />}
          {menu === 'fields' && (
            <Fields
              {...business}
              trip={
                sim.activities.find((a) => a.step.field === field.id && a.step.kind === 'shuttle')
                  ?.step.message
              }
              paused={mode === 'paused'}
              language={language}
              programs={programs}
              choose={choose}
              load={replace}
            />
          )}
          {menu === 'newFile' && farm.workspace && (
            <NewScriptFile
              programs={programs}
              language={language}
              code={code}
              create={(next, name) => {
                setPrograms(next)
                openFile(name)
              }}
            />
          )}
          {(menu === 'programs' || (schedulePreview && previewParent === 'programs')) && (
            <div hidden={schedulePreview}>
              <Programs
                garage={() => show('fleet')}
                clearMemory={() => {
                  sim.commit({ ...farm, memory: {} })
                  report('Farm memory cleared')
                }}
                farm={farm}
                field={field}
                code={code}
                language={language}
                programs={programs}
                busy={running}
                load={replace}
                advance={advance}
                preview={(days) => run(days, true)}
                activeFile={activeFile}
                openFile={openFile}
                onOpenMachines={() => show('machines')}
                onOpenOperations={() => show('operations')}
                save={savePrograms}
              />
            </div>
          )}
          {menu === 'guide' && (
            <>
              {!demo && (
                <button
                  className="example"
                  onClick={() => show('tutorial')}
                  disabled={running && mode !== 'paused'}
                >
                  <BookOpen /> Replay farm tutorial <ChevronRight />
                </button>
              )}
              <p>
                Choose Python or TypeScript above the editor. Each language keeps its own draft. The
                API and examples follow your selection. Type <code>tractor.</code> to see available
                commands. TypeScript accepts type annotations without checking types.
              </p>
              <div className="entry">
                <b>Find a tile</b>
                <p>
                  {sim.fallback
                    ? 'Read the row and column labels in the field table.'
                    : 'Select Grid below the camera controls. Point at a tile, tap it or use the arrow keys.'}{' '}
                  Each column is one 8 m section. R2 C3 is row 2, column 3, from 16 to 24 m. Scripts
                  count from zero, so row 2 is <code>field.rows[1]</code>.
                </p>
              </div>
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
                  Run {languages[language].file} to cultivate row 1. The loop over{' '}
                  <code>tractor.route</code> moves and works one 8 m section at a time. Five
                  sections complete a row. Use “Load next script” to finish the field, then plant,
                  grow and harvest. The tractor returns to the garage when your script ends.
                </p>
              </div>
              <div className="entry">
                <b>2. Deliver and reinvest</b>
                <p>
                  Six crates go into storage. Deliver them by day 3 to earn $800 and unlock carrots.
                  The grain combine comes with your farm. Buy the carrot top-lifter in Shop →
                  Harvesters before planting carrots. In Fleet, send an owned machine to a field or
                  schedule a morning harvest. Each machine uses its own shift and fuel across all
                  fields. Supply different buyers to unlock land and crops. Each buyer pays once per
                  pickup window.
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
                  sensors and wide implements. Open Crops to see all 20 crops, a seven-night
                  forecast and your field’s expected yield. Each season lasts seven days. Rain
                  restores 50 moisture before growth. Seasons limit sowing, not harvest.
                </p>
              </div>
              <div className="entry">
                <b>5. Care for the soil</b>
                <p>
                  Rotate peas or soybeans into depleted rows. Weeds appear when you repeat a
                  specialty crop or plant it on less suitable soil. In Crops, load a care script to
                  weed or fertilize. Pick fruit repeatedly and sell perishable crates before their
                  expiry morning.
                </p>
              </div>
              <div className="entry">
                <b>6. Automate your tractors</b>
                <p>
                  Load “Daily routine”, edit the crop, then save and assign it under Schedules. Each
                  morning the assigned tractors work their own fields. They share money and use
                  their local storage. Choose Preview in Schedules to check up to seven mornings
                  before you run them. Select an action to inspect the tractors and stock at that
                  point.
                </p>
              </div>
              <div className="entry">
                <b>Coordinate a field</b>
                <p>
                  In Operations, choose Set up wheat rotation to create a field plan and four jobs.
                  Preview the plan, then choose Run field to plant today. Set the plan as your
                  morning assignment to harvest, deliver and replant tomorrow.
                </p>
                <p>
                  Choose a tractor or harvester above the editor to test its jobs. Machines lets you
                  buy another unit, link jobs and transfer parked tractors. Plans call the saved
                  version of a job. Open Operations to see which machine is waiting, set field
                  priorities or write a farm plan.
                </p>
                <button className="link" onClick={() => show('operations')}>
                  Open Operations <ArrowRight />
                </button>
              </div>
              <div className="entry">
                <b>Advanced workspace</b>
                <p>
                  Select Advanced workspace in the editor toolbar to open Monaco. Press F1 for
                  commands. Hover over farm API members for help or local variables while paused for
                  their recorded values. Switch back to the standard editor at any time.
                </p>
              </div>
              <div className="entry">
                <b>Work with multiple files</b>
                <p>
                  After supplying two buyers, buy Script workspace under Shop → Farm. Choose New or
                  open a saved script from the file picker. Run and Preview use your edits on the
                  selected field. Save updates the code used by schedules and other files. To share
                  code, enable Helper in Schedules and type <code>use(</code> in another file of the
                  same language.
                </p>
              </div>
              <div className="entry">
                <b>Prepare for events</b>
                <p>
                  {(demo || !farm.events) && 'New farms can have frost, gales and rush orders. '}
                  {!demo && !farm.events && 'Turn them on for this farm in Settings. '}
                  Events start after buyer three and are announced days ahead. Water growing rows
                  before a frost. Harvest ripe rows and park before a gale. Grow rush orders early.
                  Scripts read the same notices from <code>farm.events</code>. Load “Prepare for
                  events” for a daily routine that handles all three.
                </p>
              </div>
              <div className="entry">
                <b>7. Make finished goods</b>
                <p>
                  Supply three buyers to open your first mill. In Production, build a plant and ship
                  pairs of crates. Tomorrow, start processing. Watch the batch status, then sell
                  finished goods or deliver them to a buyer. Load a plant script to automate it.
                </p>
              </div>
              <div className="entry">
                <b>8. Expand across farms</b>
                <p>
                  Buy all three home fields and supply six buyers to unlock Riverbend. Supply nine
                  to unlock Highmoor. Each adds two tractors and a depot. In Storage, open Farms
                  &amp; logistics to haul crops home or enable pickup at dawn. The warehouse holds
                  320 crates for larger orders.
                </p>
              </div>
              <div className="entry">
                <b>9. Run a year</b>
                <p>
                  Compare crop margins in Crops. Buyers pay the full market price up to today’s
                  demand, then {surplusPercent(farm)}%. Check cash flow under Farms &amp; logistics.
                  Open Schedules, load Farm manager and improve its crop rotation. Assign it to each
                  field and select 28 mornings for a full year.
                  {tokenBudget &&
                    ` Under Compact code, trim larger examples such as Farm manager to fit the ${tokenBudget.limit}-token limit.`}
                </p>
              </div>
              <p>
                Drag to pan, right-drag to orbit and scroll to zoom. Click a tractor or harvester to
                follow it. Click it again or pan to release the camera. Press Ctrl or ⌘ + Enter to
                run or pause, and Ctrl or ⌘ + F inside the editor (or the search button above the
                script) to find and replace. Click a dot beside a line or press F9 to pause before
                it runs. Line steps through code, including calculations. Continue runs to the next
                breakpoint. Step in an ordinary pause advances one action. Stop keeps completed
                sections. Five horizontal moves count as one of the 300 commands per tractor per
                run. Working immediately after a move is included.
              </p>
              <Button className="primary" onClick={() => show('examples')} disabled={running}>
                <FolderOpen /> Example scripts
              </Button>
            </>
          )}
          {menu === 'examples' && (
            <>
              <p>
                Load an example into {languages[language].file}. Edit it before running or save it
                under Schedules.
              </p>
              {Object.entries(samples)
                .filter(([name]) => name !== 'Shuttle wheat' || farm.depots.length)
                .map(([k, v]) => (
                  <button key={k} className="example" disabled={running} onClick={() => replace(v)}>
                    <ScriptIcon language={language} />
                    {k}
                    <ChevronRight />
                  </button>
                ))}
            </>
          )}
          {menu === 'developer' && player?.developer && props.slot && (
            <DeveloperTools
              slot={props.slot}
              name={save.name}
              farm={farm}
              field={field}
              checkpointDay={props.store.checkpointDay(props.slot)}
              limits={developerLimits}
              programs={programs}
              apply={developerAction}
              back={() => show('settings')}
            />
          )}
          {menu === 'settings' && (
            <>
              {!saveError ? (
                <div className="detail" role="status">
                  {saveStatus === 'saving' ? <RotateCw /> : <Check />}
                  {demo
                    ? 'Demo changes are temporary. Your saves stay untouched.'
                    : saveStatus === 'saving'
                      ? 'Saving…'
                      : savedMessage}
                </div>
              ) : (
                <>
                  {!notice && (
                    <div className="receipt warning" role="alert">
                      {saveError} Download a copy before leaving.
                    </div>
                  )}
                  <Button className="primary" onClick={recover}>
                    Download recovery copy
                  </Button>
                  <button
                    className="example"
                    onClick={async () => {
                      setNotice(undefined)
                      if (await persist()) report(savedMessage + '.')
                    }}
                  >
                    <RotateCw /> Retry save <ChevronRight />
                  </button>
                </>
              )}
              {player?.developer && (
                <button className="example" disabled={running} onClick={() => show('developer')}>
                  <Bug /> Developer tools
                  {running ? <span>Stop the run first</span> : <ChevronRight />}
                </button>
              )}
              {farm.seed && <SeedLine seed={farm.seed} />}
              {!demo &&
                (farm.events ? (
                  <div className="detail">
                    <Snowflake />
                    Farm events
                    <span>
                      {farm.served.length < EVENT_BUYERS
                        ? `After buyer ${EVENT_BUYERS}` +
                          (farm.events.perSeason > DEFAULT_EVENTS
                            ? ` · ${farm.events.perSeason}/week`
                            : '')
                        : farm.events.perSeason > DEFAULT_EVENTS
                          ? `On · ${farm.events.perSeason}/week`
                          : 'On'}
                    </span>
                  </div>
                ) : (
                  <button
                    className="example"
                    disabled={running}
                    onClick={() => {
                      sim.commit(addEvents(farm))
                      report('Farm events are on. Each one is announced days ahead.')
                    }}
                  >
                    <Snowflake />
                    Turn on farm events
                    <span>Can’t be undone</span>
                  </button>
                ))}
              {activeSeason > 1 && (
                <div className="detail">
                  <Sprout />
                  Season {activeSeason}
                  <span>{formatRuleList(seasonRules)}</span>
                </div>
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
              <button className="example" onClick={sim.toggleFollow} aria-pressed={sim.following}>
                <Crosshair />
                Follow vehicle<span>{sim.following ? 'On' : 'Off'}</span>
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
                {demo
                  ? 'Exit demo'
                  : saveError
                    ? 'Leave without saving'
                    : committing
                      ? 'Saving…'
                      : 'Manage save & exit'}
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
                  : player
                    ? 'Your scripts and farm are saved to your AcreOS account.'
                    : 'Your scripts and farm stay in this browser.'}{' '}
                Local hints stay on this device. Requesting a Gemini diagnosis shares your script,
                farm state, recent log and available field image with Google.
              </p>
            </>
          )}
          {menu === 'discard' && !demo && (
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
                  if (autosave) autosave.pending = null
                  onExit(null)
                }}
              >
                Leave without saving <ChevronRight />
              </button>
            </>
          )}
          {menu === 'restore' && (
            <>
              <p>
                Replace your {languages[language].file} draft with the original{' '}
                {demo ? 'delivery demo' : 'cultivation example'}? Your farm and saved scripts stay
                as they are.
              </p>
              <Button className="primary" onClick={() => replace(starter)}>
                Restore script
              </Button>
            </>
          )}
          {menu === 'reset' && (
            <>
              <p>
                {demo
                  ? 'Return to day 39 with the original scripts? This clears your demo changes.'
                  : activeSeason > 1
                    ? `Start Season ${activeSeason} again with six rows, $1,250 and the bakery order? This clears your progress, purchases, saved scripts and schedules in this slot, while keeping Season ${activeSeason} rules and past season records.`
                    : 'Start again with six rows, $1,250 and the bakery order? This clears your progress, purchases, saved scripts and schedules in this slot.'}
              </p>
              <Button
                className="primary"
                onClick={() => {
                  if (props.slot === null) return props.onRestartDemo()
                  setDeveloperLimits(undefined)
                  sim.commit(resetFarm(farm))
                  sim.choose(0)
                  setPrograms([])
                  openDraft({ language, code: starter })
                  sim.clearReport()
                  sim.setLogs(
                    activeSeason > 1
                      ? [
                          {
                            text: `Season ${activeSeason} · ${formatRuleList(seasonRules)}`,
                            tone: 'success',
                          },
                          { text: 'Local bakery · 6 wheat by day 3 · $800' },
                        ]
                      : welcome,
                  )
                  sim.changeView(sim.overview ? 'overview' : 'reset')
                }}
              >
                {demo ? 'Restart demo' : 'Reset farm'}
              </Button>
            </>
          )}
        </GameMenu>
      )}
      <GameSharedScriptDialog
        incoming={ready ? shared.incoming : null}
        programs={programs}
        busy={running}
        onSaveProgram={(next, message) => {
          setPrograms(next)
          report(message)
        }}
        onLoadEditor={(sharedCode, sharedLanguage) => {
          replace(sharedCode, sharedLanguage)
          append(
            `Loaded shared ${languages[sharedLanguage].name} script into editor. Review and run when ready.`,
            'success',
          )
        }}
        onClose={shared.dismiss}
      />
    </main>
  )

  return (
    <>
      {game}
      {menu === 'advance' && (
        <AdvanceDialog
          farm={farm}
          overnight={pendingAdvance === 'tomorrow' ? sim.overnight : undefined}
          cancel={() => show(null)}
          review={() => show('contracts')}
          confirm={() => {
            if (pendingAdvance === 'tomorrow') run(1)
            else if (typeof pendingAdvance === 'number') run(pendingAdvance)
            else playPreview(pendingAdvance === 'step')
          }}
        />
      )}
      {saveError && (
        <div role="alert" className="save-error">
          Progress isn’t saving. Open Settings to download a recovery copy.
        </div>
      )}
      {shopping && (
        <Shop
          {...business}
          initialItem={panel === 'silo' ? 'silo' : shopItem}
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
