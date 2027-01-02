import type { Farm as Save, Progress, SavedFarm, Slot } from '@/lib/saves'
import { accountChannel, type DeveloperAction } from '@/lib/account'
import { FarmAutosave, type FarmStore, type SaveStatus } from '@/lib/farmStore'
import { backupFilename, createBackup, recoveryBackup } from '@/lib/backups'
import { downloadBackup } from '@/components/start-menu/import-backup'
import './simulation.css'
import './operations.css'
import './farm-hud.css'
import {
  useState,
  useEffect,
  useLayoutEffect,
  useEffectEvent,
  useRef,
  useCallback,
  useMemo,
} from 'react'
import {
  ArrowLeft,
  Award,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Code,
  Coins,
  RotateCcw,
  Settings,
  Sun,
  Sunrise,
  Sprout,
  CloudRain,
  Terminal,
  Trash2,
  FolderOpen,
  ArrowRight,
  MapPin,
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
import { cn } from '@/lib/utils'
import { addEvents } from './events'
import { cashChange, clockTime, money, resetFarm, type Farm, type Program, type Step } from './farm'
import { depotCapacity, estates, siteIndex } from './logistics'
import { activeOffer, canDeliver, capacity, deliver, stored, surplusPercent } from './market'
import { farmSamples, mission, skipsRows } from './scripts'
import { YardInspector } from './YardPanel'
import { forFarm } from './yardScripts'
import { dayLesson, guidance } from './dayLesson'
import { languages, type Language } from './language'
import { editDraft, selectDraft, loadDraft, type EditorDrafts } from './drafts'
import {
  starterJobScripts,
  freshScripts,
  initialScripts,
  isStarterCaller,
  starterDoes,
} from './starterScripts'
import {
  ownCodeDraft,
  ownCodeLesson,
  ownCodeTask,
  readReadyMade,
  saveReadyMade,
  writesOwnCode,
} from './ownCode'
import { SolutionLink, TaskCard, TaskHint, TaskSolution } from './OwnCodeTask'
import { demoProgress } from './demo'
import { ScriptIcon } from './ScriptIcon'
import { RunBar, ScriptPane, runLabel, useRunKeys } from './ScriptPane'
import { Workspace } from './Workspace'
import { failedFile, type CalledTarget } from './coachFiles'
import { CoachPanel, CoachTools, Star } from './CoachPanel'
import { useCoach } from './useCoach'
import { fixFile, forgetEdits, replacedEdits, type ReplacedEdits } from './coachFix'
import { GameMenu } from './GameMenu'
import { GameSettings, type ExitDestination } from './GameSettings'
import { Shop } from './Shop'
import { Tutorial } from './tutorial/Tutorial'
import { tutorialJob } from './tutorial/lessons'
import { Contracts, Fields, Storage, type Trade } from './Business'
import { editFile, programLanguage, saveDrafts } from './programLibrary'
import { jobLinks } from './scriptCalls'
import { ScriptReference } from './ScriptReference'
import { linkedScript, readJobHash } from './scriptReferences'
import { replaceBrowserHash } from './scriptShare'
import { draftSources } from './scriptBundle'
import { ScriptTabs } from './ScriptTabs'
import { visitScript, reconcileTabs, lastVisited, tabKey, type ScriptTab } from './openScripts'
import { ScriptFiles } from './ScriptFiles'
import { Programs } from './Programs'
import { Production } from './ProductionPanel'
import { Farms } from './Farms'
import type { ShopItem } from './shopScenes'
import { HarvesterGarage } from './HarvesterGarage'
import { MachineManager } from './MachineManager'
import { Operations } from './Operations'
import { FleetControls, NewFleetScript } from './FleetControls'
import {
  jobMachine,
  linkJob,
  preferredJob,
  reconcileMachineFiles,
  type FleetTarget,
  type ScriptSetup,
} from './fleetPrograms'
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
import {
  award,
  farmGoals,
  findAchievement,
  isRare,
  observe,
  resetAchievements,
  restoreAchievements,
  seeAchievement,
  startRun,
  titleOf,
  unseenCount,
  type AchievementId,
  type Achievements,
} from './achievements'
import { AchievementUnlock } from './AchievementUnlock'
import { SeedRack } from './SeedRack'
import { RunPreview } from './RunPreview'
import { GameSharedScriptDialog, useSharedScriptHash } from './SharedScriptDialog'
import { unlocks, useSimulation, welcome, type RunResult } from './useSimulation'

const titles = {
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
  fleet: 'Fleet and parking',
  machines: 'Machines',
  operations: 'Operations',
  newFleetScript: 'New fleet script',
  production: 'Production',
  stock: 'Storage & market',
  programs: 'Scripts & schedules',
  report: 'Run report',
  preview: 'Script preview',
  newSeason: 'Start a new season',
  rack: 'Seed rack',
  solution: 'One solution',
}
type Menu = keyof typeof titles | null
const departments = [
  ['contracts', Truck, 'Contracts'],
  ['crops', Sprout, 'Crops'],
  ['fleet', Wheat, 'Fleet'],
  ['stock', Warehouse, 'Storage'],
  ['production', Factory, 'Production'],
  ['shop', Store, 'Shop'],
  ['programs', CalendarClock, 'Schedules'],
  ['rack', Award, 'Seed rack'],
] as const
const management = [
  ['fields', MapPin, 'Fields'],
  ['machines', Tractor, 'Machines'],
  ['operations', ListTree, 'Operations'],
  ['farms', Route, 'Logistics'],
  ...departments,
] as const

type GameProps =
  | {
      slot: Slot
      store: FarmStore
      save: Save
      tutorial?: boolean
      onExit: (destination: ExitDestination) => void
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
  // Demo farms are never saved, so they have nothing to collect.
  const offered = ([key]: readonly [string, ...unknown[]]) => !demo || key !== 'rack'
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

  const [startingScripts] = useState(() => initialScripts(farm, progress))
  const [editor, setEditor] = useState<EditorDrafts>(startingScripts.editor)
  const [programs, setPrograms] = useState<Program[]>(() => saveDrafts(startingScripts.programs))
  const [activeFile, setActiveFile] = useState(startingScripts.activeFile ?? progress?.activeFile)
  const active = programs.find((p) => p.name === activeFile)
  const roster = useMemo(() => machines(farm), [farm])
  const [pickedId, setPickedId] = useState(progress?.machineId)
  const selectedMachine =
    active?.role === 'machine' ? jobMachine(roster, active, fieldId, pickedId) : undefined
  const machineId = selectedMachine?.id
  // Empty targets have no file to persist. Keep the setup form local to the panel.
  const [setup, setSetup] = useState<ScriptSetup>()
  const setupMachine =
    typeof setup === 'object' && setup.role === 'machine'
      ? roster.find((m) => m.id === setup.machineId)
      : undefined
  const [tabs, setTabs] = useState<ScriptTab[]>(() => visitScript([], fieldId))
  useLayoutEffect(() => {
    if (!setup && !running)
      setTabs((current) => visitScript(current, fieldId, activeFile, machineId))
  }, [activeFile, machineId, fieldId, setup, running])
  const activeTab = tabs.find((tab) => tab.name === activeFile && tab.machineId === machineId)
  const machineFiles = useRef(startingScripts.machineFiles ?? progress?.machineFiles ?? {})
  const lastGlobal = useRef(active?.role ? undefined : activeFile)
  const clockMachine = visibleMachine(roster, sim.focusedId, fieldId)
  const [creating, setCreating] = useState<{ target: FleetTarget; rotation: boolean; back: Menu }>()
  const [previewParent, setPreviewParent] = useState<'programs' | 'operations'>('programs')
  const language = active ? programLanguage(active) : (editor.language ?? 'python')
  const code = active ? (active.draft ?? active.code) : editor.code
  const { backup, loadedScript } = editor
  const [replaced, setReplaced] = useState<ReplacedEdits[]>([])
  const beforeFix = replacedEdits(replaced, active)?.before
  const loadedCode = useRef(loadedScript ? editor.code : undefined)
  const file = active?.name ?? languages[language].file
  const driveCommand =
    language === 'typescript' ? 'tractor.driveToField()' : 'tractor.drive_to_field()'
  const samples = farmSamples(farm, language, fieldId)
  const [demoBase] = useState(() => (demo ? demoProgress() : undefined))
  const demoStarter =
    demoBase?.language === language ? demoBase.code : demoBase?.otherDrafts?.[language]?.code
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
  const [panel, setPanel] = useState<Menu | 'shop' | 'silo' | 'advance'>(null)
  const [tutorial, setTutorial] = useState(!demo && props.tutorial ? 'new' : undefined)
  const [shopItem, setShopItem] = useState<ShopItem>()
  const shopping = panel === 'shop' || panel === 'silo'
  const menu = shopping || !ready ? null : panel
  const shopTrigger = useRef<HTMLButtonElement>(null)
  const [selectedCrop, setSelectedCrop] = useState<Crop>()
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>()
  const [reference, setReference] = useState(false)
  const [err, setErr] = useState('')
  const lesson = demo ? undefined : dayLesson(farm)
  // Scheduled work can change the field overnight, so only combine sleep and harvest on a manual farm.
  const teach =
    lesson === 'nextDay' ||
    (lesson === 'wait' &&
      !programs.some((p) => p.fields.length || p.enabled) &&
      !farm.ownedHarvesters.some((k) => farm.fleet?.[k]?.morning !== undefined))
  const tutor = useCoach(sim, code, language, err, {
    playerSession: player?.session,
    teach,
    library: { programs, file: activeFile, machineId },
    limits: developerLimits,
  })
  const { cancel: cancelCoachRequest } = tutor
  const resumeLesson = !!tutor.answer && !tutor.stale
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
  const objective = useMemo(
    () => guidance(farm, fieldId, language, teach),
    [farm, fieldId, language, teach],
  )
  const [readyMade, setReadyMade] = useState(readReadyMade)
  const ownCode = !demo && !readyMade && writesOwnCode(farm)
  const role = active?.role
  const task = useMemo(
    () =>
      ownCode
        ? ownCodeTask(
            farm,
            fieldId,
            language,
            objective,
            role ? { role, machine: selectedMachine } : undefined,
          )
        : undefined,
    [ownCode, farm, fieldId, language, objective, role, selectedMachine],
  )
  const [writing, setWriting] = useState(0)
  const [taskPinned, setTaskPinned] = useState(false)
  const offer = activeOffer(farm)
  const { sound } = sim
  const saveTimer = useRef<number | undefined>(undefined)

  const [achievements, setAchievements] = useState<Achievements>(() =>
    demo ? { earned: [] } : restoreAchievements(progress?.achievements, farm),
  )
  const collected = useRef(achievements)
  const [waiting, setWaiting] = useState<AchievementId[]>([])
  const [celebrating, setCelebrating] = useState<AchievementId[]>()
  const [packet, setPacket] = useState<AchievementId>()
  const rackButton = useRef<HTMLButtonElement>(null)
  function collect(next: Achievements) {
    collected.current = next
    setAchievements(next)
  }
  function unlock(next: Achievements, ids: AchievementId[], at: Farm) {
    const { state, fresh } = award(next, ids, at)
    if (state !== collected.current) collect(state)
    if (!fresh.length) return
    setWaiting((current) => [...current, ...fresh])
    for (const id of fresh)
      append('Achievement unlocked · ' + titleOf(findAchievement(id)!), 'success')
  }
  function witness(details: Parameters<typeof startRun>[0]) {
    if (demo) return
    const run = startRun(details)
    return (before: Farm, step: Step) => {
      const { state, ids } = observe(collected.current, before, step.state, step, run)
      // Check the farm on every step too. Money earned in a run can be spent before it ends.
      unlock(state, [...ids, ...farmGoals(step.state)], step.state)
    }
  }
  useEffect(() => {
    if (!demo) unlock(collected.current, farmGoals(farm), farm)
  }, [farm])
  // Wait until the player is looking at the field. Anything missed stays marked in the rack.
  const watching = ready && !panel && !shared.incoming && !tutorial && !tutor.visible
  useEffect(() => {
    if (!watching) setCelebrating(undefined)
    else if (!celebrating && waiting.length) {
      const rare = waiting.find((id) => isRare(findAchievement(id)!))
      const next = rare ? [rare] : waiting.slice(0, 3)
      setCelebrating(next)
      setWaiting(waiting.filter((id) => !next.includes(id)))
    }
  }, [watching, celebrating, waiting])
  function openPacket(id?: AchievementId) {
    setPacket(id)
    if (id) collect(seeAchievement(collected.current, id))
  }

  function persist() {
    window.clearTimeout(saveTimer.current)
    return autosave?.flush()
  }

  useEffect(() => {
    if (machineId && activeFile && machineFiles.current[machineId] !== activeFile) {
      machineFiles.current = { ...machineFiles.current, [machineId]: activeFile }
    }
    if (!autosave) return
    const last = autosave.pending ?? autosave.latest.progress
    autosave.pending = {
      farm,
      fieldId,
      ...editor,
      programs,
      activeFile,
      machineId,
      machineFiles: machineFiles.current,
      speed,
      follow: closeUp,
      developerLimits,
      ...(!demo && { achievements }),
    }
    const before = last?.programs?.find((p) => p.name === activeFile)
    // Keep completed passes and management actions durable. Coalesce editor keystrokes only.
    if (
      last?.farm === farm &&
      last.achievements === achievements &&
      last.fieldId === fieldId &&
      last.activeFile === activeFile &&
      last.machineId === machineId &&
      last.language === editor.language &&
      (active
        ? !!before && (before.draft ?? before.code) !== code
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
    achievements,
  ])
  useEffect(() => {
    if (!autosave) return
    function flush() {
      if (autosave?.pending) void persist()
    }
    function onVisibilityChange() {
      if (document.hidden) flush()
    }
    const stopRetrying = autosave.keepRetrying()
    const reconnect = () => autosave.reconnect()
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
    window.addEventListener('online', reconnect)
    return () => {
      stopRetrying()
      window.removeEventListener('online', reconnect)
      window.removeEventListener('beforeunload', beforeLeave)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      flush()
    }
  }, [autosave])
  useEffect(() => {
    // A background retry can succeed while the player decides whether to leave.
    if (panel === 'discard' && saveStatus === 'saved') setPanel('settings')
  }, [panel, saveStatus])
  useEffect(() => {
    if (!player || !autosave || typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel(accountChannel)
    channel.onmessage = async () => {
      // A sign-out in another tab closes a clean farm. Keep any unsaved
      // progress available for a recovery download if the session has ended.
      if (await autosave.flush()) onExit('menu')
    }
    return () => channel.close()
  }, [player, autosave, onExit])
  useEffect(() => {
    if (logArea.current) logArea.current.scrollTop = logArea.current.scrollHeight
  }, [logs, finished, backup, beforeFix, openField, wide, writing])
  useEffect(() => {
    if (menu === 'programs' && wasSchedulePreview.current)
      menuContent.current?.querySelector<HTMLElement>('[aria-label="Preview schedule"]')?.focus()
    wasSchedulePreview.current = schedulePreview
  }, [menu, schedulePreview])

  function show(next: typeof panel, item?: ShopItem) {
    setShopItem(item)
    if ((menu === 'preview' || sim.preview) && running) sim.stop(true)
    if (next !== 'crops') setSelectedCrop(undefined)
    setPacket(undefined)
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
        else onExit('manage')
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
  async function exitFarm(destination: ExitDestination) {
    if (demo) return onExit()
    if (saveError) return show('discard')
    if (running) sim.stop()
    setCommitting(true)
    if (await persist()) onExit(destination)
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
  async function startNewSeason(replace: boolean, nextSave: Save) {
    if (props.slot === null || !autosave) return
    setCommitting(true)
    try {
      if (!(await persist())) {
        throw new Error('This tab could not save. Resolve the save conflict in Settings first.')
      }
      let targetSlot = props.slot
      if (replace) await props.store.write(targetSlot, autosave.latest, nextSave)
      else targetSlot = await props.store.create(nextSave)
      // Another tab may have signed out and closed this game during the save.
      if (!app.current) return
      if (props.onSwitchSave) props.onSwitchSave({ slot: targetSlot, farm: nextSave })
      else onExit('manage')
    } finally {
      setCommitting(false)
    }
  }
  function recover() {
    if (!autosave?.pending) return
    try {
      const copy = { ...autosave.latest, progress: autosave.pending }
      downloadBackup(recoveryBackup(copy), 'recovery-' + backupFilename(copy))
      report('Recovery download started. Use Import backup to restore it as a new farm.')
    } catch (e) {
      report((e as Error).message, true)
    }
  }
  function invalidateHint() {
    tutor.clear()
    setErr('')
    setMissed(false)
    sim.setLine(0)
  }
  const trade: Trade = (change, message) => {
    if (running) return
    try {
      const next = change(farm)
      sim.commit(next)
      if (!demo) {
        const { state, ids } = observe(collected.current, farm, next)
        unlock(state, ids, next)
      }
      const location = machineId && machines(next).find((m) => m.id === machineId)?.fieldId
      if (typeof location === 'number' && location !== fieldId) sim.choose(location)
      if (next.served.length > farm.served.length) sound.play('achievement')
      const reward = unlocks(farm, next)
      report(message + (reward ? ' · ' + reward : ''))
      announceOwnCode(farm, next)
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
    [activeFile, cancelCoachRequest],
  )
  function scratchDraft(target: Language) {
    const goal = guidance(farm, fieldId, target, teach)
    const own = ownCode ? ownCodeTask(farm, fieldId, target, goal) : undefined
    return selectDraft(editor, target, own ? ownCodeDraft(own, target) : goal.code)
  }
  function openFile(name?: string, unitId?: string, files = programs, at = fieldId) {
    invalidateHint()
    const file = files.find((p) => p.name === name)
    setSetup(undefined)
    if (!file?.role) lastGlobal.current = name
    if (file?.role === 'field' && file.fields.length && !file.fields.includes(at))
      at = file.fields[0]
    if (file?.role === 'machine') {
      const unit = jobMachine(roster, file, at, unitId ?? pickedId)
      setPickedId(unit?.id)
      sim.choose(unit?.fieldId ?? at)
      sim.focusMachine(unit?.id)
      if (unit && (!sim.following || unit.id !== sim.focusedId)) sim.changeView('follow')
    } else {
      setPickedId(undefined)
      sim.focusMachine()
      if (fieldId !== at) sim.choose(at)
      if (file?.role) sim.changeView('overview')
      else if (sim.following) sim.changeView('free')
    }
    setActiveFile(name)
    setWide(false)
    setReference(false)
    show(null)
    setFinished(false)
  }

  // The file to return to after the tutorial opens a job to show its ID.
  // Switch only the file, so the camera and any error for the coach stay as they are.
  const beforeJob = useRef<{ name?: string; machineId?: string; shown: string; tabbed: boolean }>(
    undefined,
  )
  function showTutorialJob() {
    if (setup || (active?.scriptId && selectedMachine)) return
    const job = tutorialJob(farm, fieldId, programs, code)
    if (!job) return
    beforeJob.current = {
      name: activeFile,
      machineId: pickedId,
      shown: tabKey(job.name, job.unit.id),
      tabbed: tabs.some((tab) => tab.name === job.name && tab.machineId === job.unit.id),
    }
    setPickedId(job.unit.id)
    setActiveFile(job.name)
  }
  function leaveTutorialJob() {
    const back = beforeJob.current
    beforeJob.current = undefined
    // Keep a file the player opened on their own.
    if (!back || setup || tabKey(activeFile, machineId) !== back.shown) return
    if (!back.tabbed)
      setTabs((current) => current.filter((tab) => tabKey(tab.name, tab.machineId) !== back.shown))
    const kept = programs.some((p) => p.name === back.name)
    setPickedId(kept ? back.machineId : undefined)
    setActiveFile(kept ? back.name : undefined)
  }

  function selectTab(tab: ScriptTab) {
    if (tab !== activeTab || setup) openFile(tab.name, tab.machineId, programs, tab.fieldId)
  }
  function closeTab(tab: ScriptTab) {
    if (!tab.name) return
    const remaining = tabs.filter((item) => item !== tab)
    setTabs(remaining)
    if (tab.name === lastGlobal.current) lastGlobal.current = undefined
    if (tab === activeTab) selectTab(lastVisited(remaining))
  }

  const openJobLink = useEffectEvent(() => {
    const link = readJobHash(window.location.hash)
    if (!link) return
    replaceBrowserHash('')
    const file = linkedScript(programs, link.machineId, link.scriptId)
    if (slot !== link.slot || !file) {
      append('That script link is unavailable in this farm.', 'error')
    } else if (running || menu || shopping || tutor.visible) {
      append('Return to the idle editor before opening a script link.', 'sub')
    } else {
      openFile(file.name, link.machineId)
    }
  })
  useEffect(() => {
    if (!ready) return
    openJobLink()
    const onHashChange = () => openJobLink()
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [ready])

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
    return preferredJob(programs, id, machineFiles.current, active)
  }
  function globalFile() {
    return programs.find((p) => !p.role && p.name === lastGlobal.current)?.name
  }

  function pickOnMap(id?: string) {
    // Following a vehicle during playback must not replace the running file.
    sim.focusMachine(id)
    if (running) return
    if (!id && !selectedMachine && !setupMachine) return
    const job = id ? linkedJob(id) : undefined
    invalidateHint()
    setReference(false)
    setFinished(false)
    setPickedId(id)
    setActiveFile(id ? job?.name : globalFile())
    setSetup(id && !job ? { role: 'machine', machineId: id } : undefined)
  }

  function pickMachine(id: string) {
    const job = linkedJob(id)
    if (job) return openFile(job.name, id)
    pickOnMap(id)
    sim.changeView('follow')
  }

  function switchTarget(target?: FleetTarget) {
    if (!target) return openFile(globalFile())
    if (target.role === 'machine') return pickMachine(target.machineId)
    const plans = programs.filter((p) => p.role === target.role)
    const plan =
      plans.find((p) =>
        target.role === 'field' ? p.fields.includes(target.fieldId) : p.enabled,
      ) ?? plans.find((p) => !p.fields.length)
    if (plan) openFile(plan.name)
    else {
      openFile(globalFile())
      setSetup(target)
    }
  }

  function savePrograms(next: Program[], message: string, renamed?: string) {
    setTabs((current) => reconcileTabs(current, next, renamed))
    machineFiles.current = reconcileMachineFiles(machineFiles.current, next, renamed)
    setPrograms(next)
    setReplaced((current) =>
      current.filter(({ name }) => {
        const file = next.find((p) => p.name === name)
        return file && file.code === programs.find((p) => p.name === name)?.code
      }),
    )
    if (lastGlobal.current && !next.some((p) => p.name === lastGlobal.current))
      lastGlobal.current = renamed
    if (activeFile && !next.some((p) => p.name === activeFile)) {
      setActiveFile(renamed)
      if (!renamed && machineId) {
        setPickedId(undefined)
        sim.focusMachine()
        sim.changeView('free')
      }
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

  function applyFix(value: string, called?: CalledTarget) {
    const fixed = fixFile(programs, called ? called.name : active?.name, value, replaced)
    if (!fixed) return called ? undefined : replace(value)
    invalidateHint()
    setPrograms(fixed.programs)
    setReplaced(fixed.replaced)
    if (called) return openFile(called.name, called.machineId, fixed.programs, called.fieldId)
    setSetup(undefined)
    setWide(false)
    setReference(false)
    setFinished(false)
  }

  function loadStarter() {
    try {
      const result = starterJobScripts(farm, fieldId, language, programs)
      setPrograms(result.programs)
      replace(result.code)
    } catch (error) {
      report((error as Error).message, true)
    }
  }

  function announceOwnCode(before: Farm, after: Farm) {
    if (!demo && !readyMade && !writesOwnCode(before) && writesOwnCode(after))
      append(
        'From now on you write your own field scripts. Settings can bring back ready-made ones.',
        'sub',
      )
  }
  function complete({ before, after, fieldId: source, steps, days }: RunResult) {
    setFinished(true)
    announceOwnCode(before, after)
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
      steps.every((s) => !s.vehicle && !s.program && s.kind !== 'wait' && s.kind !== 'buy' && s.kind !== 'buy_harvester')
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
    if (!days && (setup || !code.trim())) return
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
      farm.contract?.due === farm.day &&
      (code === samples.Grow ||
        // Saved copies of the previous Grow example still get the deadline warning.
        code === samples.Grow.replace('farm.sleep()', 'farm.wait(1)'))
    ) {
      advance(1)
      return
    }
    invalidateHint()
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
      witness({ source: code, language, filename: activeFile, programs }),
    )
  }
  function dispatch(source: string) {
    if (running || !ready) return
    invalidateHint()
    setFinished(false)
    show(null)
    setExpandPlayback(false)
    setDispatching(true)
    sim.run(
      source,
      language,
      [],
      0,
      complete,
      setErr,
      false,
      'Harvester dispatch',
      developerLimits,
      undefined,
      witness({ language, programs: [] }),
    )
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
  function nextDay() {
    setPendingAdvance('tomorrow')
    show('advance')
  }
  function choose(id: number) {
    if (id === fieldId) return
    if (setup) {
      setSetup(undefined)
      sim.focusMachine()
    }
    sim.choose(id)
    if (!running && selectedMachine?.kind === 'tractor') {
      const unit = roster.find((m) => m.fieldId === id && active?.machines?.includes(m.id))
      const plan = programs.find((p) => p.role === 'field' && p.fields.includes(id))
      setActiveFile(unit ? linkedJob(unit.id)?.name : plan?.name)
      setPickedId(unit?.id)
      sim.focusMachine(unit?.id)
    } else if (!running && active?.role === 'field') {
      const plan = programs.find((p) => p.role === 'field' && p.fields.includes(id))
      if (plan || active.fields.length) setActiveFile(plan?.name)
    }
    if (!running) invalidateHint()
  }
  const starterReady = useMemo(
    () =>
      !demo &&
      !running &&
      !setup &&
      starterDoes(
        objective,
        farm,
        fieldId,
        programs,
        language,
        code,
        active && { file: active, machineId },
      ),
    [demo, running, setup, objective, farm, fieldId, programs, language, code, active, machineId],
  )
  const objectiveLoaded = !setup && (code === objective.code || starterReady)
  const own =
    task && !objectiveLoaded
      ? {
          task,
          write() {
            if (task.elsewhere) openDraft(scratchDraft(language))
            else if (setup) setSetup(undefined)
            show(null)
            showWorkspace()
            setReference(false)
            setWriting((n) => n + 1)
            setTaskPinned(true)
          },
          solve: () => show('solution'),
        }
      : undefined
  useEffect(() => {
    if (!writing) return
    // Let a closing menu hand focus back before the editor takes it.
    const timer = window.setTimeout(() => {
      const workspace = app.current?.querySelector<HTMLElement>('.workspace')
      workspace?.scrollIntoView({ block: 'nearest' })
      workspace
        ?.querySelector<HTMLElement>('.monaco-editor [role="textbox"], .cm-content')
        ?.focus({ preventScroll: true })
    }, 50)
    return () => window.clearTimeout(timer)
  }, [writing])
  function next() {
    if (running) return
    if (objective.target !== undefined) {
      choose(objective.target)
    } else if (objective.action === 'deliver') {
      if (!offer) return
      show('contracts')
      trade(deliver, offer.name + ' delivered · +' + money(offer.reward))
    } else if (objective.action) show(objective.action, objective.machine)
    else if (objectiveLoaded) run()
    else replace(objective.code)
  }
  useEffect(() => {
    if (shopping) return () => shopTrigger.current?.focus()
  }, [shopping])
  function cancelSetup() {
    if (setupMachine && !active) openFile(globalFile())
    else setSetup(undefined)
  }
  function saveEditor() {
    if (running) return
    // Open files save as the player types.
    if (active) void persist()
    else setSetup('save')
  }
  function showWorkspace() {
    setWide(false)
    setExpandPlayback(false)
  }
  useRunKeys(
    !ready || shopping || !!menu || !!shared.incoming || tutor.visible,
    run,
    setup && !wide && !running ? cancelSetup : showWorkspace,
  )
  const navigation = objective.action || objective.target !== undefined
  const lessonShown = !!objective.lesson && !running && !err && !missed
  const firstPreview = demo && farm === progress?.farm && code === demoStarter
  const nextLabel = firstPreview
    ? 'Preview delivery'
    : navigation
      ? objective.title
      : (objectiveLoaded ? 'Run · ' : 'Load · ') + objective.title
  const weather = calendar(farm.day, farm.seed)
  const compactMax = codeLimit(farm, language)
  const tokenBudget =
    compactMax !== null
      ? { used: bundledCodeSize(code, language, programs), limit: compactMax }
      : undefined
  const activeSeason = seasonNumber(farm)
  const seasonRules = activeRules(farm)
  const business = { farm, field, busy: running, trade, open: show }
  const unseen = Math.max(0, unseenCount(achievements) - (celebrating?.length ?? 0))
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
  // The tutorial can show another file while keeping this error.
  const fault =
    err && !running && !setup && !beforeJob.current
      ? failedFile(err, programs, activeFile)
      : undefined
  const failed = fault && {
    name: fault.name,
    open() {
      const id = jobLinks(code, language, programs).find((link) => link.name === fault.name)
        ?.machineId
      openFile(fault.name, id)
      if (fault.line) sim.setLine(fault.line)
    },
  }
  const taskInConsole = !!own && !running && !missed && (finished || (taskPinned && !err))
  const answer = tutor.answer
  const coach =
    task && answer?.label === 'Local hint'
      ? {
          ...tutor,
          answer: { ...answer, lesson: ownCodeLesson(answer.lesson, objective, task) },
        }
      : tutor
  const game = (
    <main
      ref={app}
      inert={!ready || shopping}
      className={cn('app farmHud', wide && 'wide', openField && 'openField', shopping && 'away')}
    >
      <FieldView
        coachRows={tutor.rows}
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
          </header>
        }
        navigation={
          <nav className="farmNav" aria-label="Farm management">
            {departments.filter(offered).map(([key, , text]) => (
              <button
                key={key}
                ref={key === 'shop' ? shopTrigger : key === 'rack' ? rackButton : undefined}
                onClick={() => show(key)}
                aria-label={text}
                aria-description={
                  key === 'stock'
                    ? `${stored(farm)} stored`
                    : key === 'rack' && unseen
                      ? `${unseen} new`
                      : undefined
                }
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
                {key === 'rack' && unseen > 0 && <b className="rackCount">{unseen}</b>}
              </button>
            ))}
            <button className="farmSettings" aria-label="Settings" onClick={() => show('settings')}>
              <Settings />
              <span className="farmNavLabel">
                <span>Settings</span>
              </span>
            </button>
          </nav>
        }
        sim={sim}
        inspector={
          sim.inspectedId &&
          farm.parking && (
            <YardInspector
              id={sim.inspectedId}
              farm={farm}
              fieldId={fieldId}
              busy={running}
              trade={trade}
              language={language}
              close={sim.closeInspector}
            />
          )
        }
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
        objective={own && <TaskCard {...own} />}
        choose={choose}
        advance={nextDay}
        open={show}
        unlock={
          celebrating && (
            <AchievementUnlock
              key={celebrating.join()}
              ids={celebrating}
              rack={rackButton}
              done={() => setCelebrating(undefined)}
              open={(id) => {
                show('rack')
                openPacket(id)
              }}
            />
          )
        }
      />
      <Workspace>
        <ScriptPane
          choose={choose}
          run={() => run()}
          preview={() => run(0,true)}
          coachLine={tutor.line}
          failed={failed || undefined}
          sim={sim}
          language={language}
          code={code}
          filename={activeFile}
          machineId={machineId}
          programs={programs}
          openFile={openFile}
          save={saveEditor}
          helpers={programs
            .filter((p) => p.helper && p !== active && programLanguage(p) === language)
            .map((p) => p.name)}
          openTabs={tabs}
          fileBar={
            <>
              <FleetControls
                roster={roster}
                field={field}
                active={active}
                selected={setup ? setupMachine : selectedMachine}
                running={running}
                choose={switchTarget}
                creating={setup}
                create={setSetup}
              >
                {!setup && (
                  <ScriptFiles
                    farm={farm}
                    programs={programs}
                    machineId={machineId}
                    active={active}
                    language={language}
                    locked={running}
                    busy={running}
                    open={(name, scratch) =>
                      scratch ? openDraft(scratchDraft(scratch)) : openFile(name)
                    }
                    newFile={!active?.role ? () => setSetup('global') : undefined}
                  />
                )}
              </FleetControls>
              <ScriptTabs
                tabs={tabs}
                active={setup ? undefined : activeTab}
                programs={programs}
                roster={roster}
                draftLanguage={editor.language ?? 'python'}
                locked={running}
                select={selectTab}
                close={closeTab}
              />
            </>
          }
          setup={
            setup && (
              <div className="scriptSetup" inert={running}>
                <NewFleetScript
                  key={setupMachine?.id ?? (typeof setup === 'string' ? setup : setup.role)}
                  farm={farm}
                  programs={programs}
                  language={language}
                  code={code}
                  target={setup}
                  inline
                  link={
                    setupMachine &&
                    ((name) => {
                      const next = linkJob(farm, programs, name, setupMachine.id, true)
                      setPrograms(next)
                      openFile(name, setupMachine.id, next)
                    })
                  }
                  create={(next, name) => {
                    setPrograms(next)
                    openFile(name, setupMachine?.id, next)
                  }}
                />
              </div>
            )
          }
          setupTitle={setup === 'save' ? 'Save script' : 'New script'}
          cancelSetup={cancelSetup}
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
          {active?.scriptId && (
            <ScriptReference
              key={active.scriptId + machineId}
              scriptId={active.scriptId}
              unit={selectedMachine}
              slot={slot}
            />
          )}
          {!active && (
            <button
              title="Save draft as a script"
              aria-label="Save draft as a script"
              disabled={running}
              className="icon"
              onClick={saveEditor}
            >
              <SaveIcon />
            </button>
          )}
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
          disabled={!running && (!!setup || !code.trim())}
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
            <span className="consoleLabel"><Terminal /> Console</span>
            <CoachTools tutor={tutor} disabled={running} onOpen={() => void tutor.open()} />
            {sim.report && !running && (
              <button className="reportLink" onClick={() => show('report')}>
                Run report
              </button>
            )}
            <div className="spacer" />
            <button
              className="icon"
              aria-label="Clear console"
              title="Clear console"
              onClick={() => {
                sim.setLogs([])
                setFinished(false)
                setTaskPinned(false)
                setErr('')
              }}
            >
              <Trash2 />
            </button>
          </nav>
          <div className="logs" ref={logArea} role="log">
            {logs.map(({ text, tone }, i) => (
              <div className={tone} key={i}>
                <ChevronRight size={14} />
                <span>{text}</span>
              </div>
            ))}
            {lessonShown && (
              <div className="dayLesson">
                <Sunrise size={14} />
                <span>{objective.description}</span>
              </div>
            )}
            {taskInConsole && (
              <>
                <div className="taskLog">
                  <Code size={14} />
                  <span>
                    Next · {own.task.title}. {own.task.goal}
                    <span className="taskHint">
                      <TaskHint text={own.task.hint} />
                    </span>
                  </span>
                </div>
                <SolutionLink solve={own.solve} />
              </>
            )}
            {!own && !running && (finished || lessonShown) && !missed && (
              <button className="link" onClick={next}>
                {navigation || objectiveLoaded || code === objective.code
                  ? nextLabel
                  : 'Load next script · ' + objective.title}
                <ArrowRight />
              </button>
            )}
            {failed && (
              <button className="link" onClick={failed.open}>
                Open {failed.name}
                <ArrowRight />
              </button>
            )}
            {(err || (finished && missed)) && !running && (
              <button
                className="link"
                disabled={!!tutor.phase}
                aria-haspopup="dialog"
                onClick={() => void tutor.open(!resumeLesson && tutor.available)}
              >
                <Star />
                {resumeLesson ? 'Resume lesson' : tutor.available ? 'Diagnose with Gemini' : 'Show local hint'}
              </button>
            )}
            {!running && !setup && !active && backup !== undefined && backup !== code && (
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
            {!running && !setup && active && beforeFix !== undefined && beforeFix !== code && (
              <button
                className="link"
                onClick={() => {
                  invalidateHint()
                  setPrograms(editFile(programs, active.name, beforeFix))
                  setReplaced(forgetEdits(replaced, active.name))
                  setReference(false)
                  setFinished(false)
                }}
              >
                <RotateCcw />
                Restore previous script
              </button>
            )}
            {!running && !finished && !lessonShown && !err && !taskInConsole && (
              <div className="prompt">
                <ChevronRight />
                <i />
              </div>
            )}
          </div>
        </div>
      </Workspace>
      {menu && menu !== 'advance' && (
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
              menu === 'newSeason' ||
              menu === 'newFleetScript') &&
              'operationsMenu',
            menu === 'preview' && 'previewMenu',
            menu === 'settings' && 'settingsMenu',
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
                {management.filter(offered).map(([key, Icon, text]) => (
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
          {menu === 'report' && sim.report && <RunReportPanel report={sim.report} />}
          {menu === 'solution' && task && (
            <TaskSolution
              task={task}
              code={objective.code}
              language={language}
              load={() => replace(objective.code)}
            />
          )}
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
                achievements,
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
                append(name + ' created.', 'success')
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
                if (enabled && setupMachine?.id === id && !active) {
                  setSetup(undefined)
                  setActiveFile(name)
                  setPickedId(id)
                } else if (name === activeFile && enabled && !machineId) {
                  setPickedId(id)
                  sim.focusMachine(id)
                } else if (name === activeFile && id === machineId && !enabled) {
                  setActiveFile(globalFile())
                  setPickedId(undefined)
                  sim.focusMachine()
                  sim.changeView('free')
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
            <CropBook
              {...business}
              initialCrop={selectedCrop}
              language={language}
              load={(source) => replace(forFarm(farm, source, language, fieldId))}
            />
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
          {menu === 'rack' && (
            <SeedRack
              state={achievements}
              farm={farm}
              farmName={save.name}
              programs={programs}
              selected={packet}
              select={openPacket}
            />
          )}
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
              teach={teach}
              own={own}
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
                drafts={draftSources(editor)}
                openFile={openFile}
                onOpenMachines={() => show('machines')}
                onOpenOperations={() => show('operations')}
                save={savePrograms}
              />
            </div>
          )}
          {menu === 'guide' && (
            <>
              {!demo && !tutorial && (
                <button
                  className="example"
                  disabled={running}
                  onClick={() => {
                    show(null)
                    showWorkspace()
                    setTutorial('replay')
                  }}
                >
                  <BookOpen /> Replay farm tutorial
                  {running ? <span>Stop the run first</span> : <ChevronRight />}
                </button>
              )}
              <p>
                Choose Global scripts above the editor, then farm.py for Python or farm.ts for
                TypeScript. Each language keeps its own draft. The API and examples follow your
                selection. Type <code>tractor.</code> to see available commands. TypeScript accepts
                type annotations without checking types.
              </p>
              <div className="entry">
                <b>Call a job from a global script</b>
                <p>
                  A job drives one machine. Pick a tractor or harvester above the editor to open
                  its jobs. Click the job’s ID at the top of the editor, choose Copy run call and
                  paste it into your global script. Copy script ID copies only the ID, which stays
                  the same if you rename the job. Edits to a job save automatically, and the global
                  script uses them on its next run.
                </p>
              </div>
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
                <b>Get help from the coach</b>
                <p>
                  When a script fails or leaves work undone, choose Gemini coach above the console.
                  It highlights the rows and the line involved and asks you to predict what the code
                  does. Review fix shows a suggested change before you use it. Local hints work
                  offline. A live Gemini diagnosis needs Google sign-in.
                </p>
              </div>
              <div className="entry">
                <b>1. Supply the bakery</b>
                <p>
                  Run {languages[language].file} to list your vehicles and call the tractor’s Whole
                  field job, which picks up the cultivator in the
                  parking yard, cultivates every row and puts the cultivator back. Click the tractor to see how it moves and
                  works one 8 m section at a time. Your edits save automatically, and the global
                  script uses them on its next run. Choose “Load next script” to plant, then load and run <code>farm.sleep()</code> to
                  ripen the wheat overnight. Load the harvest script in the morning.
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
                <b>Skip days from code</b>
                <p>
                  Run <code>farm.sleep()</code> in {languages[language].file} or another global script
                  to start the next morning. Crops grow, shifts reset and scheduled work runs before
                  the next line. You can also press Next day above the field.
                </p>
                {lesson !== 'nextDay' && (
                  <>
                    <p>
                      Pass a number from 1 to 30. For example, <code>farm.sleep(3)</code> skips
                      three nights. Daily routines, machine scripts and plans can’t advance time.
                      Existing scripts can still use <code>farm.wait()</code>.
                    </p>
                    <button
                      className="link"
                      disabled={running}
                      onClick={() => replace(samples['Automate three seasons'])}
                    >
                      Load “Automate three seasons” <ArrowRight />
                    </button>
                  </>
                )}
              </div>
              {!demo && (
                <div className="entry">
                  <b>Write your own scripts</b>
                  <p>
                    Ready-made scripts guide you through your first two buyers. After that, and
                    from the start of every later season, each field task states its goal and one
                    or two commands that help. Choose Write the script to jump to the editor, or
                    Show a solution to see a finished script. Deliveries, menus and waiting still
                    take one click. Turn on Ready-made scripts at every step in Settings to get
                    finished scripts back.
                  </p>
                </div>
              )}
              <div className="entry">
                <b>3. Plan the shift</b>
                <p>
                  Tractors start without a tool. Click a tool in the parking yard to see its spot
                  number. Call tractor.move(parking.get(4)) to drive to spot 4, tractor.attach() to
                  pick up whatever tool is there and {driveCommand} to head out. Attaching fails in
                  a spot without a tool. Afterwards, tractor.park(4) returns to that spot and
                  tractor.detach() leaves the tool there. Any machine or tool can use
                  any free spot. Click one in the yard to see what it is or move it. The A84 needs
                  8 minutes each way, 4 to hitch and 36 per pass. Each tractor starts at 06:00 with
                  60 L. Refills take 12 minutes. Shifts end at 18:00.
                </p>
                <p>
                  Harvesters have their own scripts. There you drive with{' '}
                  {driveCommand.replace('tractor', 'harvester')}, harvester.move, harvester.work()
                  and harvester.park(), or hand over whole rows with harvester.harvest(rows).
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
                  Choose a vehicle and create a job, or start one from an example under Start with.
                  Click its short ID above the editor, choose Copy
                  run call and paste it into Global scripts. Click the underlined ID in the code to
                  open the job. Use Operations to schedule plans and set field priorities.
                </p>
                <button className="link" onClick={() => show('operations')}>
                  Open Operations <ArrowRight />
                </button>
              </div>
              <div className="entry">
                <b>Switch between scripts</b>
                <p>
                  Click an underlined ID to open a job in a tab. Select the previous tab to return
                  to the caller. Closing a tab keeps your edits. An orange dot marks a script that
                  needs a fix before it can run.
                </p>
              </div>
              <div className="entry">
                <b>Desktop editor</b>
                <p>
                  Monaco opens by default on desktop. Press F1 for commands, F12 to jump to a
                  definition, Shift + F12 for references or F2 to rename a symbol. Open Editor
                  settings in the toolbar to customize the display and shortcuts. Use the
                  workspace button to switch between Monaco and the standard editor.
                </p>
              </div>
              <div className="entry">
                <b>Work with multiple files</b>
                <p>
                  Under Global scripts, choose New or open a saved script in the file picker. Each
                  file saves as you type, and schedules and other files use your latest edits. To share code, enable Helper in Schedules and
                  type <code>use(</code> in another file of the same language.
                </p>
              </div>
              <div className="entry">
                <b>Farm computer</b>
                <p>
                  After supplying two buyers, buy the Farm computer under Shop → Farm or with{' '}
                  <code>farm.buy(Gear.Computer)</code>. Scripts can then compare buyers with{' '}
                  <code>farm.orders</code>, read the week’s rain forecast with{' '}
                  <code>weather.forecast(2)</code> and check a machine’s fuel and shift time from a
                  plan. Farm plans can also inspect other fields with{' '}
                  <code>
                    {language === 'typescript' ? 'fields.east.hasRipe()' : 'fields.east.has_ripe()'}
                  </code>
                  . Each new season starts without the computer, so guard these commands with{' '}
                  <code>
                    {language === 'typescript' ? 'farm.hasComputer' : 'farm.has_computer'}
                  </code>
                  . Load “Farm computer” to try choosing an order your field can fill.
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
                see its jobs. Click it again or pan to return to Global scripts. During a run,
                moving the camera leaves the script open. Press Ctrl or ⌘ + Enter to run or pause,
                and Ctrl or ⌘ + F inside the editor (or the search button above the script) to find
                and replace. Click a dot beside a line or press F9 to pause before it runs. Line
                steps through code, including calculations. Continue runs to the next breakpoint.
                Step in an ordinary pause advances one action. Stop keeps completed sections. Five
                horizontal moves count as one of the 300 commands per tractor per run. Working
                immediately after a move is included.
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
                  <button
                    key={k}
                    className="example"
                    disabled={running}
                    onClick={() => (k === 'Whole field' ? loadStarter() : replace(v))}
                  >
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
            <GameSettings
              sim={sim}
              slot={slot}
              name={save.name}
              saveStatus={saveStatus}
              developer={player?.developer ? () => show('developer') : undefined}
              readyMade={readyMade}
              toggleReadyMade={() => {
                saveReadyMade(!readyMade)
                setReadyMade(!readyMade)
              }}
              enableEvents={() => {
                sim.commit(addEvents(farm))
                report('Farm events are on. Each one is announced days ahead.')
              }}
              reset={() => show('reset')}
              retry={async () => {
                setNotice(undefined)
                if (await persist()) report('Progress saved.')
              }}
              recover={recover}
              exit={exitFarm}
            />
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
                  onExit('menu')
                }}
              >
                Leave without saving <ChevronRight />
              </button>
            </>
          )}
          {menu === 'restore' && (
            <>
              <p>
                Restore the {languages[language].file} starter?{' '}
                {demo
                  ? 'This reloads the delivery demo.'
                  : 'The global script calls Whole field on this field’s primary tractor. A new job is added if needed. Your saved scripts keep their edits.'}
              </p>
              <Button
                className="primary"
                onClick={() => (demoStarter ? replace(demoStarter) : loadStarter())}
              >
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
                    ? `Start Season ${activeSeason} again with six rows, $1,250 and the bakery order? This clears your progress, purchases, saved scripts and schedules in this slot, while keeping Season ${activeSeason} rules, past season records and seed packets from earlier seasons.`
                    : 'Start again with six rows, $1,250 and the bakery order? This clears your progress, purchases, seed packets, saved scripts and schedules in this slot.'}
              </p>
              <Button
                className="primary"
                onClick={() => {
                  if (props.slot === null) return props.onRestartDemo()
                  setDeveloperLimits(undefined)
                  setWaiting([])
                  collect(resetAchievements(collected.current, farm))
                  const fresh = resetFarm(farm)
                  const result = freshScripts(fresh, language)
                  sim.commit(fresh)
                  sim.choose(0)
                  setTabs(visitScript([], 0))
                  machineFiles.current = {}
                  setPrograms(result.programs)
                  setReplaced([])
                  openDraft(result.editor)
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
        target={shared.incoming ? { farm, fieldId, drafts: draftSources(editor) } : undefined}
        busy={running}
        onSaveProgram={(next, message, open) => {
          setPrograms(next)
          if (open) openFile(open, undefined, next)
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
      <CoachPanel
        tutor={coach}
        apply={applyFix}
        applyToFile={applyFix}
        localFarm={!demo && !player}
      />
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
      {ready && tutorial && (
        <Tutorial
          sim={sim}
          app={app}
          opening={tutorial === 'new'}
          worker={selectedMachine?.id}
          starterLoaded={
            !setup && !active && field.rows.some((row) => row.state === 'soil') &&
            isStarterCaller(farm, fieldId, programs, language, code)
          }
          job={
            !setup && active?.scriptId && selectedMachine
              ? { name: active.name, scriptId: active.scriptId, unit: selectedMachine }
              : undefined
          }
          showJob={showTutorialJob}
          leaveJob={leaveTutorialJob}
          failed={!!err}
          covered={!!panel || reference || !!shared.incoming || tutor.visible}
          wide={wide}
          showWorkspace={showWorkspace}
          close={() => {
            setTutorial(undefined)
            if (tutorial === 'new')
              append('Replay the tutorial any time from the Field guide.', 'sub')
          }}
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
