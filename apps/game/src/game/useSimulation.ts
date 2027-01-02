import { awayMachines } from './fieldWorld'
import { withParking, yardOf } from './yard'
import type { Snapshot } from './debug'
import { languages, scriptKey, type Language } from './language'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Progress } from '@/lib/saves'
import {
  cashChange,
  clockTime,
  initial,
  newGame,
  names,
  shiftTime,
  withRunLimits,
  type Farm,
  type RunLimits,
  type Program,
  type Step,
} from './farm'
import { eventTonight } from './events'
import { harvesterNames } from './harvesters'
import { machineView, machines, visibleMachine } from './machines'
import { buyer, offers } from './market'
import { activeRules, formatRuleList, seasonNumber } from './seasons'
import { createPlayer, scheduleStop, type Activity, type Clip } from './playback'
import { newReport, recordCommit, type Report } from './runReport'
import type { RunHistory } from './runHistory'
import { workCue } from './farmAudio'
import { useFarmAudio } from './useFarmAudio'
import type { Acceleration } from './graphics'
import type { World } from './world'
import type { CameraMode, Showcase, View } from './fieldCamera'

type PlaybackPhase = 'idle' | 'loading' | 'running' | 'paused' | 'stepping'
export type Log = { text: string; tone?: 'success' | 'error' | 'sub' }
export type RunResult = { before: Farm; after: Farm; fieldId: number; steps: Step[]; days: number }
export const welcome: Log[] = [
  { text: 'Local bakery · 6 wheat by day 3 · $800', tone: 'success' },
  { text: 'Run the global script to list your vehicles and start Whole field.' },
  { text: 'Click the tractor to edit Whole field. Click again to return to Global scripts.', tone: 'sub' },
]

const milestones: Record<number, string> = {
  1: 'Carrots and two new orders unlocked.',
  2: 'Corn, Direct drill, East Field, Farm computer and recurring orders unlocked.',
  3: 'Six crops, the flour mill and oil press unlocked. Open Production to build.',
  4: 'South Field, six crops, the sugar factory and regional distributor unlocked.',
  5: 'Cotton, sugarcane, strawberries, grapes, the winery and textile mill unlocked.',
  6: 'All 20 crops, Riverbend and the warehouse unlocked. Open the shop to expand.',
  9: 'Highmoor unlocked. Buy your third farm to supply the national retailers.',
  [offers.length]:
    'All ' + offers.length + ' buyers supplied! Open Contracts to start a new season.',
}

export function unlocks(before: Farm, after: Farm) {
  if (after.served.length === before.served.length) return ''
  const messages: string[] = []
  const shipped = Object.values(buyer('distributor', after).needs).reduce((a, b) => a + b, 0)
  if (after.served.includes('distributor') && !before.served.includes('distributor'))
    messages.push('Regional supplier! You shipped ' + shipped + ' crates together.')
  // Fast runs commit a whole morning, possibly with several new deliveries.
  for (let count = before.served.length + 1; count <= after.served.length; count++)
    if (milestones[count]) messages.push(milestones[count])
  if (seasonNumber(after) === 1 && after.served.length === 1)
    messages.push('Your next crop shows how to skip days with farm.wait().')
  return messages.join(' ')
}

export function useSimulation(
  progress: Progress | undefined,
  ready: boolean,
  kind: 'farm' | 'demo' | 'practice' | 'debug',
  seed?: string,
  events?: number,
  pickMachine?: (id?: string) => void,
) {
  const practiceStart = kind === 'practice' ? progress?.farm : undefined
  const yarded = kind === 'farm' || kind === 'demo'
  const [farm, setFarm] = useState(() =>
    progress ? (yarded ? withParking(progress.farm) : progress.farm) : yarded ? newGame(seed, events) : initial(seed, events),
  )
  const [fieldId, setFieldId] = useState(progress?.fieldId ?? 0)
  const [phase, setPhase] = useState<PlaybackPhase>('idle')
  const stepping = phase === 'stepping'
  const mode = stepping ? 'running' : phase
  const [preview, setPreview] = useState<Clip[] | null>(null)
  const [lastClips, setLastClips] = useState<Clip[]>([])
  const [activities, setActivities] = useState<Activity[]>([])
  const [report, setReport] = useState<Report>()
  const recording = useRef<Report | null>(null)
  const history = useRef<RunHistory | undefined>(undefined)
  const attempt = useRef<RunHistory | null>(null)
  function endAttempt(outcome: RunHistory['outcome']) {
    if (attempt.current) history.current = { ...attempt.current, outcome, after: current.current }
    attempt.current = null
  }
  const [automatic, setAutomatic] = useState(false)
  const [speed, setSpeed] = useState(progress?.speed ?? 5)
  const [logs, setLogs] = useState<Log[]>(() => {
    if (kind === 'practice' || kind === 'debug') return []
    if (kind === 'demo')
      return [
        { text: 'Automation demo · Supply the Growers’ co-op', tone: 'success' },
        {
          text: 'Preview the delivery, then choose Run all. Field plans send harvesters and tractors to work on all three fields.',
        },
        { text: 'Demo changes are temporary. Your saves stay untouched.', tone: 'sub' },
      ]
    if (!progress) return welcome
    const field = farm.fields[fieldId]
    const season = seasonNumber(farm)
    const rules = activeRules(farm)
    if (season > 1 && farm.day === 1 && farm.harvests === 0 && farm.deliveries === 0) {
      return [
        {
          text: `Season ${season} · ${formatRuleList(rules)}`,
          tone: 'success',
        },
        { text: 'Local bakery · 6 wheat by day 3 · $800' },
        { text: 'Your saved scripts are ready in Schedules (unscheduled).', tone: 'sub' },
      ]
    }
    return [
      {
        text: (season > 1 ? `Season ${season} restored` : 'Farm restored') + ' · Day ' + farm.day,
        tone: 'success',
      },
      {
        text:
          field.name +
          ' · ' +
          (field.tool === 'none' ? 'No tool attached' : names[field.tool] + ' connected'),
      },
    ]
  })
  const [line, highlight] = useState(0)
  const [breakpoints] = useState(() => new Map<string, number[]>())
  const [snapshot, setSnapshot] = useState<Snapshot & { text?: string }>()
  function setLine(n: number) {
    highlight(n)
    setSnapshot(undefined)
  }
  // The saved preference chooses the opening shot. A vehicle lock lasts only in this field.
  const [cameraMode, setCameraMode] = useState<CameraMode>(
    progress?.follow === false ? 'overview' : 'free',
  )
  const [acceleration, setAcceleration] = useState<Acceleration | 'unavailable'>()
  const sceneReady = acceleration !== undefined
  const fallback = acceleration === 'unavailable'
  const canvas = useRef<HTMLCanvasElement>(null)
  const world = useRef<World | null>(null)
  const overnight = useCallback<World['overnight']>((frame) => world.current?.overnight(frame), [])
  const grid = useCallback<World['grid']>((project) => world.current?.grid(project), [])
  const [player] = useState(createPlayer)
  const job = useRef<ReturnType<typeof player.play> | null>(null)
  const clock = useRef<HTMLTimeElement>(null)
  const current = useRef(farm)
  const selected = useRef(fieldId)
  const focused = useRef(progress?.machineId)
  const [focusedId, setFocusedId] = useState(progress?.machineId)
  // The machine or tool described in the card above the dock.
  const inspected = useRef<string | undefined>(undefined)
  const [inspectedId, setInspectedId] = useState<string>()
  function inspect(id?: string) {
    inspected.current = id
    setInspectedId(id)
  }
  const onPick = useRef(pickMachine)
  onPick.current = pickMachine
  const frame = useRef<Activity[]>([])
  const rate = useRef(speed)
  function operation(actions: Activity[], id: number) {
    return (
      (focused.current &&
        actions.find((a) => a.step.field === id && a.step.machineId === focused.current)) ||
      actions.find((a) => a.step.field === id)
    )
  }
  const sound = useFarmAudio(ready && mode !== 'paused')

  // Animation draws many frames of the same committed farm. Project parked
  // tractors only when that snapshot or the visible field changes.
  function fleetState(f: Farm, id: number) {
    const roster = machines(f)
    const tractorPoses = Object.fromEntries(
      roster
        .filter((m) => m.kind === 'tractor' && m.fieldId === id)
        .map((m) => [m.id, machineView(f, m.id, id).fields[id]]),
    )
    return { machines: roster, tractorPoses, yard: f.parking && yardOf(f, id) }
  }
  const fleetCache = useRef<{ farm: Farm; id: number; view: ReturnType<typeof fleetState> }>(null)
  function visibleFleet() {
    if (kind === 'practice') return
    const f = current.current
    const id = selected.current
    const last = fleetCache.current
    if (last && last.farm === f && last.id === id) return last.view
    const view = fleetState(f, id)
    fleetCache.current = { farm: f, id, view }
    return view
  }
  function sceneField() {
    const f = current.current
    return {
      ...f.fields[selected.current],
      ...visibleFleet(),
      selectedMachineId: inspected.current ?? focused.current,
      event: eventTonight(f, 'frost')
        ? ('frost' as const)
        : eventTonight(f, 'gale')
          ? ('gale' as const)
          : undefined,
      silo: f.silo,
      ownedHarvesters: f.ownedHarvesters,
      awayHarvesters: awayMachines(f, selected.current, frame.current),
      plants: Object.keys(f.plants),
      shipping: Object.values(f.plants).some((plant) => plant.incoming > 0),
    }
  }

  function append(text: string, tone?: Log['tone']) {
    setLogs((l) => [...l.slice(-100), { text, tone }])
  }

  function draw() {
    const id = selected.current
    const action = operation(frame.current, id)
    world.current?.draw(sceneField(), action?.step, action?.progress, frame.current)
  }

  function updateClock() {
    const action = operation(frame.current, selected.current)
    const unit =
      focused.current &&
      visibleMachine(visibleFleet()?.machines ?? [], focused.current, selected.current)
    const minutes =
      !action && unit
        ? unit.minutes
        : shiftTime(current.current.fields[selected.current], action?.step, action?.progress)
    const text = clockTime(Math.floor(minutes))
    if (clock.current && clock.current.textContent !== text) clock.current.textContent = text
  }

  function choose(id: number) {
    if (id !== selected.current) inspect()
    selected.current = id
    setFieldId(id)
    draw()
    updateClock()
  }

  function focusMachine(id?: string) {
    if (id && id !== inspected.current) inspect()
    focused.current = id
    setFocusedId(id)
    draw()
    updateClock()
  }

  function commit(f: Farm) {
    if (yarded) f = withParking(f)
    current.current = f
    setFarm(f)
    if (!f.fields[selected.current]) choose(0)
    else {
      draw()
      updateClock()
    }
  }

  function stop(silent = false) {
    if (recording.current?.days.length) {
      recording.current.stopped = !silent
      setReport(recording.current)
    }
    recording.current = null
    if (!silent) endAttempt('stopped')
    attempt.current = null
    const scheduled =
      automatic ||
      frame.current.some((a) => !!a.step.program && !a.step.machineId && !a.step.planName)
    job.current?.stop()
    job.current = null
    frame.current = []
    updateClock()
    setPhase('idle')
    setPreview(null)
    setAutomatic(false)
    setActivities([])
    setLine(0)
    if (!silent) {
      draw()
      const message = scheduled
        ? 'Stopped. Completed sections kept. Remaining work skipped until the next morning.'
        : 'Stopped. Completed sections kept.'
      append(practiceStart ? 'Stopped. The next run starts on a fresh field.' : message, 'sub')
    }
  }

  useEffect(() => {
    let alive = true
    import('@/game/world')
      .then(async (mod) => {
        if (!alive) return
        const farm = current.current
        const initial = sceneField()
        const w = await mod.makeWorld(
          canvas.current!,
          initial,
          cameraMode === 'overview',
          kind !== 'practice',
          setCameraMode,
          kind === 'practice'
            ? undefined
            : (id) => {
                if (!yarded) return onPick.current?.(id)
                inspect(id)
                // Tools have no scripts, so the editor returns to the global scripts.
                if (!id?.startsWith('tool-')) onPick.current?.(id)
                else if (focused.current) onPick.current?.()
                draw()
              },
        )
        if (!alive) {
          w.dispose()
          return
        }
        world.current = w
        if (kind === 'debug')
          w.view(window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'rows' : 'follow')
        else if (progress?.machineId && progress.follow) w.view('follow')
        // Frame the crops. The free camera would open on the parked tractors.
        else if (kind === 'demo') w.view('rows')
        if (initial.id !== selected.current || farm !== current.current) draw()
        if (w.acceleration === 'software' && !practiceStart)
          append('Software rendering detected. See Settings for GPU acceleration tips.', 'sub')
        setAcceleration(w.acceleration)
      })
      .catch((e) => {
        console.warn(e)
        if (alive) setAcceleration('unavailable')
      })
    return () => {
      alive = false
      stop(true)
      player.dispose()
      world.current?.dispose()
      world.current = null
    }
  }, [])

  const changeView = useCallback((view: View) => {
    // Automatic coach framing must keep the file that the lesson refers to.
    const leaving = ['free', 'reset', 'overview', 'overhead'].includes(view)
    if (leaving && inspected.current) {
      inspect()
      draw()
    }
    if (focused.current && leaving) onPick.current?.()
    world.current?.view(view)
  }, [])

  function run(
    source: string,
    language: Language,
    programs: Program[],
    days: number,
    finish: (result: RunResult) => void,
    onFailure: (message: string) => void,
    inspect = false,
    filename?: string,
    limits?: RunLimits,
    machineId?: string,
    // Every committed step, with the farm as it was before. Long schedules commit a whole
    // morning at once and report its steps right after.
    observed?: (before: Farm, step: Step) => void,
  ) {
    if (job.current || !ready) return
    // Reset an actual attempt before planning so even a script that fails to
    // compile leaves the map, clock and error on the same field. Previews only
    // reset the visible field once the player starts playback.
    if (practiceStart && !inspect) commit(practiceStart)
    const before = practiceStart ?? current.current
    const target = practiceStart ? 0 : selected.current
    const program = !days && filename ? programs.find((p) => p.name === filename) : undefined
    const all: Step[] = []
    recording.current =
      program?.role ||
      programs.some((p) => p.fields.length || p.enabled || (!days && p.machines?.length)) ||
      farm.ownedHarvesters.some((k) => farm.fleet?.[k]?.morning !== undefined)
        ? newReport()
        : null
    const fast = days > 7
    attempt.current =
      practiceStart || fast
        ? null
        : {
            code: source,
            file: filename,
            machineId,
            fieldId: target,
            scheduled: days > 0,
            outcome: 'finished',
            before,
            after: before,
            steps: [],
          }
    if (fast) history.current = undefined
    setAutomatic(days > 0)
    setLine(0)
    if (!inspect)
      append(
        days
          ? 'Advancing to day ' + (before.day + days) + '…'
          : 'Running ' + (filename ?? languages[language].file) + '…',
        'success',
      )
    const rootLines = breakpoints.get(scriptKey(language, source, filename))
    const fileLines = new Map<string, number[]>()
    if (!days) {
      for (const p of programs) {
        if (!p.helper && p.role !== 'machine' && !p.fields.length) continue
        // Practice has one unnamed draft. On the farm every saved script has its own file.
        const key = scriptKey(
          p.language ?? 'python',
          p.code,
          practiceStart && !p.role ? undefined : p.name,
        )
        const lines = breakpoints.get(key)
        if (lines?.length) fileLines.set(p.name, lines)
      }
    }
    const debugging = !days && (rootLines?.length || fileLines.size)
    const script = (s: Snapshot) =>
      s.script ? programs.find((p) => p.name === s.script)?.code : source
    function inspectLine(s: Snapshot) {
      highlight(s.script ? 0 : s.line)
      setSnapshot({ ...s, text: script(s)?.split('\n')[s.line - 1] })
    }
    function fail(message: string, snapshot?: Snapshot) {
      endAttempt('failed')
      stop(true)
      if (!days) setLine(Number(message.match(/^Line (\d+)/)?.[1]) || 0)
      if (snapshot) inspectLine(snapshot)
      append(message, 'error')
      onFailure(message)
    }
    function launch(remaining: number) {
      setPhase('loading')
      let dirty = false
      const start = remaining === days ? before : current.current
      try {
        job.current = player.play({
          language,
          code: days ? 'farm.wait(1)' : source,
          farm: withRunLimits(start, limits),
          fieldId: target,
          program,
          machineId: program?.role === 'machine' ? machineId : undefined,
          programs: programs
            .filter((p) => p.fields.length || p.helper || p.role === 'machine' || p.enabled)
            .map(({ draft, ...p }) => p),
          speed: () => rate.current,
          fast,
          preview: inspect,
          manual: !days,
          fromGarage: !days && !practiceStart && !program?.role,
          debugHelpers: !rootLines?.length ? [...fileLines.keys()] : [],
          breakpoint: debugging
            ? (s) => !!(s.script ? fileLines.get(s.script) : rootLines)?.includes(s.line)
            : undefined,
          inspectLine(s) {
            const id = s.fieldId ?? target
            if (selected.current !== id) choose(id)
            inspectLine(s)
            setPhase('paused')
          },
          incomplete: () =>
            append(
              'Trace limit reached or replay differed. Remaining actions will run without line stops.',
              'sub',
            ),
          previewMornings: inspect ? days : 0,
          ready(clips) {
            if (inspect) setPreview(clips)
            if (!practiceStart) setLastClips(clips)
            setPhase(inspect ? 'paused' : 'running')
          },
          stepped: () => setPhase('paused'),
          fail,
          frame(actions) {
            const previous = frame.current
            frame.current = actions
            updateClock()
            // Other fields share this yard. Invalidate it on departure and
            // return, without rendering every animation frame of a remote trip.
            const changed =
              previous.length !== actions.length ||
              actions.some((a, i) => previous[i].step !== a.step)
            const yardChanged =
              changed &&
              [...previous, ...actions].some(
                ({ step }) =>
                  step.field !== selected.current &&
                  (step.vehicle || current.current.fields[step.field]?.tool === 'harvester'),
              )
            // Several steps can commit in one tick. Only paint its final visible state.
            if (
              dirty ||
              yardChanged ||
              actions.some(
                (a) =>
                  a.step.field === selected.current &&
                  ['work', 'move', 'drive', 'park', 'shuttle'].includes(a.step.kind) ||
                  (a.step.field === selected.current && !!a.step.yard),
              )
            ) {
              draw()
              dirty = false
            }
            if (
              previous.length === actions.length &&
              actions.every((a, i) => previous[i].step === a.step && previous[i].line === a.line)
            )
              return
            setActivities(actions)
            const first = operation(actions, target) ?? actions[0]
            if (!days) {
              const step = first?.step
              // A nested job points to its immediate caller. That caller may
              // itself be a field plan invoked by a farm plan or farm.wait().
              if (!step?.program || step.program === program?.name) setLine(first?.line ?? 0)
              else if (step.planName === (program?.name ?? languages[language].file))
                setLine(step.planLine ?? 0)
              else setLine(0)
            }
          },
          commit(step) {
            const prior = current.current
            attempt.current?.steps.push(step)
            if (recording.current && !fast) recordCommit(recording.current, prior, step)
            const { runLimits, ...f } = step.state
            current.current = f
            setFarm(f)
            if (
              fast ||
              step.vehicle ||
              step.yard ||
              prior.fields[step.field]?.tool === 'harvester' ||
              (step.field === selected.current &&
                ['work', 'move', 'drive', 'park', 'shuttle', 'attach', 'buy'].includes(
                  step.kind,
                )) ||
              step.kind === 'wait' ||
              prior.silo !== f.silo ||
              ['build', 'ship', 'buy_harvester'].includes(step.kind)
            )
              dirty = true
            const label = step.program
              ? [f.fields[step.field].name, step.machineName, step.program]
                  .filter(Boolean)
                  .join(' · ') + ' · '
              : ''
            const model = step.vehicle?.from.activeHarvester
            const message =
              model && step.machineName
                ? step.message.replace(harvesterNames[model] + ' · ', '')
                : step.message
            if (fast) {
              const sales = f.deliveries - prior.deliveries
              append(
                'Day ' +
                  f.day +
                  ' · ' +
                  cashChange(f.balance - prior.balance) +
                  (sales ? ' · ' + sales + ' delivered' : '') +
                  (f.spoiled > prior.spoiled
                    ? ' · ' + (f.spoiled - prior.spoiled) + ' spoiled'
                    : ''),
                sales ? 'success' : 'sub',
              )
              updateClock()
            } else
              append(
                label + message,
                step.error
                  ? 'error'
                  : ['print', 'deliver', 'rush', 'sell'].includes(step.kind)
                    ? 'success'
                    : undefined,
              )
            if (!practiceStart && f.served.length > prior.served.length) {
              sound.play('achievement')
            } else if (!fast && step.field === selected.current) {
              const cue = workCue(prior, step)
              if (cue) sound.play(cue)
            }
            const unlocked = unlocks(prior, f)
            if (unlocked && !practiceStart) append(unlocked, 'success')
            if (!fast) observed?.(prior, step)
          },
          done(steps) {
            if (fast) {
              // This entire morning was just committed as one save point.
              let prior = start
              for (const step of steps) {
                if (recording.current) recordCommit(recording.current, prior, step)
                observed?.(prior, step)
                prior = step.state
                for (const news of step.night ?? []) append(news)
                if (step.error) {
                  all.push(step)
                  append(step.message, 'error')
                } else if (['print', 'deliver', 'rush'].includes(step.kind)) {
                  append(step.message, 'success')
                }
              }
            } else all.push(...steps)
            const after = current.current
            const failed = steps.some((s) => s.error)
            if (
              !inspect &&
              remaining > 1 &&
              (fast ? !failed : !scheduleStop(before, after, failed))
            ) {
              job.current?.stop()
              frame.current = []
              setActivities([])
              if (dirty) draw()
              launch(remaining - 1)
              return
            }
            endAttempt('finished')
            stop(true)
            draw()
            finish({ before, after, fieldId: target, steps: all, days })
          },
        })
      } catch (e) {
        fail((e as Error).message)
      }
    }
    launch(days)
  }

  return {
    demo: kind === 'demo',
    farm,
    fieldId,
    field: farm.fields[fieldId],
    focusedId,
    focusMachine,
    inspectedId,
    closeInspector() {
      inspect()
      if (!focused.current) world.current?.view('free')
      draw()
    },
    choose,
    commit,
    run,
    stop,
    preview,
    lastClips,
    mode,
    activities,
    automatic,
    stepping,
    line,
    snapshot,
    breakpoints,
    setLine,
    speed,
    report,
    lastRun: () => history.current,
    clearReport: () => {
      history.current = undefined
      setReport(undefined)
      setLastClips([])
    },
    logs,
    setLogs,
    append,
    overview: cameraMode === 'overview',
    following: cameraMode === 'follow',
    pickVehicle: (x: number, y: number) => world.current?.pickVehicle(x, y) ?? false,
    ready,
    sceneReady,
    fallback,
    acceleration,
    canvas,
    grid,
    overnight,
    sound,
    clock,
    changeView,
    showcase: (id?: string, options?: Showcase) => world.current?.showcase(id, options),
    capture: () => world.current?.capture() ?? '',
    running: mode !== 'idle',
    pause() {
      if (!job.current || mode === 'loading') return
      if (preview && practiceStart) commit(practiceStart)
      setPreview(null)
      if (snapshot) setLine(0)
      setPhase(job.current.pause() ? 'paused' : 'running')
    },
    step() {
      if (!job.current || mode !== 'paused') return
      if (preview && practiceStart) commit(practiceStart)
      setPreview(null)
      if (snapshot) setLine(0)
      job.current.step()
      setPhase('stepping')
    },
    changeSpeed(value: number) {
      rate.current = value
      setSpeed(value)
    },
    toggleFollow() {
      changeView(cameraMode === 'follow' ? 'free' : 'follow')
    },
  }
}
