import { useCallback, useEffect, useRef, useState } from 'react'
import {
  coach,
  coachAccess,
  CoachError,
  guestCoach,
  retryCoach,
  retryGuestCoach,
  type CoachAccess,
} from './coach'
import { historyFor, targetState, type CalledTarget, type CoachLibrary } from './coachFiles'
import { coachHint, diagnosis } from './coachRequest'
import { retryFailureLimit } from './coachRetry'
import type { Farm, Program, RunLimits } from './farm'
import { createFixCheck, type FixCheck, type FixGoal } from './fixCheck'
import {
  guestCodeLimit,
  guestPracticeRetry,
  guestPracticeScenario,
  guestRequest,
  guestRetry,
  guestScenario,
} from './guestCoach'
import type { Language } from './language'
import type { Lesson } from './lesson'
import type { FleetRole } from './machineExamples'
import { runnable } from './planRequest'
import { createPlanner } from './playback'
import type { PracticeCoach } from './practice/coach'
import type { useSimulation } from './useSimulation'

// What a diagnosis request contained, recorded when it was sent.
export type CoachInspection = {
  language: Language
  lines: number
  mode: 'demo' | 'practice' | 'farm'
  role: FleetRole | 'practice' | 'demo'
  // Rows on the inspected field.
  rows: number
  // Names of the called scripts that fit in the request.
  calledFiles: string[]
  hasImage: boolean
  // Whether the last run or attempt was part of the report. Log lines alone
  // don't count, because a farm opens with welcome messages.
  hasHistory: boolean
}

type Answer = {
  lesson: Lesson
  source: string
  // Set when the lesson's line and fix belong to a called file.
  target?: CalledTarget
  label: 'Gemini' | 'Local hint' | 'Saved Gemini example'
  id: number
  // Both are absent for local hints, which come from game rules.
  inspected?: CoachInspection
  test?: FixTest
}

type Failure = Extract<FixCheck, { passed: false }>
type Retry = (failure: Failure) => Promise<{ lesson: Lesson; target?: CalledTarget }>

// What a test run depends on.
type Basis = {
  code: string
  language: Language
  farm: Farm
  fieldId: number
  file?: string
  machineId?: string
  programs?: Program[]
  limits?: RunLimits
}

export type FixTest = {
  basis: Basis
  status: 'testing' | 'retrying' | 'stopped' | 'unavailable' | 'done'
  result?: FixCheck
  // True when this fix is Gemini's second attempt.
  retried?: boolean
  // Why the test or the second attempt didn't happen.
  problem?: string
  // Asks Gemini again. Dropped once used.
  retry?: Retry
}

const sameLibrary = (a: Program[] = [], b: Program[] = []) =>
  a === b ||
  (a.length === b.length &&
    a.every((p, i) => p === b[i] || (p.name === b[i].name && p.role === b[i].role)) &&
    JSON.stringify(runnable(a)) === JSON.stringify(runnable(b)))

const sameBasis = (a: Basis, b: Basis) =>
  a.code === b.code &&
  a.language === b.language &&
  a.farm === b.farm &&
  a.fieldId === b.fieldId &&
  a.file === b.file &&
  a.machineId === b.machineId &&
  a.limits === b.limits &&
  sameLibrary(a.programs, b.programs)

// Diagnoses this browser can still get today without signing in.
const guestsLeft = (access: CoachAccess | null) =>
  access && !access.player ? (access.guest?.left ?? 0) : 0

const busy = (test?: FixTest) => test?.status === 'testing' || test?.status === 'retrying'

export function useCoach(
  sim: ReturnType<typeof useSimulation>,
  code: string,
  language: Language,
  error: string,
  {
    playerSession,
    checkOnMount = false,
    teach = false,
    library,
    demo = false,
    example: saved,
    limits,
    goal: given,
    practice,
  }: {
    playerSession?: string
    checkOnMount?: boolean
    teach?: boolean
    library?: CoachLibrary
    // The /debug demo, where guests may ask for a few diagnoses.
    demo?: boolean
    // Saved response shown when a live diagnosis on /debug doesn't happen.
    example?: Lesson
    // Developer limits that real runs on this farm use.
    limits?: RunLimits
    // A pass/fail goal for suggested fixes. Without one a fix only has to run.
    goal?: FixGoal
    // A coding exercise, with its own hints, request and goal.
    practice?: PracticeCoach
  } = {},
) {
  const goal = practice?.goal ?? given
  const [visible, setVisible] = useState(false)
  const [gate, setGate] = useState<CoachAccess>()
  const [session, setSession] = useState<string | null>()
  const scenario = practice?.guestAllowed ? guestPracticeScenario : demo ? guestScenario : undefined
  const tooLongForGuest = !!scenario && code.length > guestCodeLimit
  // Only offer the live action when the server supports it.
  const [offered, setOffered] = useState(!checkOnMount)
  const [guestOffered, setGuestOffered] = useState(false)
  useEffect(() => {
    if (!checkOnMount) return
    let cancelled = false
    coachAccess(undefined, scenario).then(
      (access) => {
        if (cancelled) return
        setOffered(!!access)
        setGuestOffered(guestsLeft(access) > 0)
      },
      () => {
        if (!cancelled) setOffered(false)
      },
    )
    return () => {
      cancelled = true
    }
  }, [checkOnMount, scenario])
  const [phase, setPhase] = useState<'checking' | 'thinking'>()
  const [inspecting, setInspecting] = useState<CoachInspection>()
  const [message, setMessage] = useState('')
  const [answer, setAnswer] = useState<Answer>()
  const [hidden, setHidden] = useState(false)
  // True once the player declined a live diagnosis or it failed for this run.
  const [declined, setDeclined] = useState(false)
  const request = useRef(0)
  // The run the player asked to diagnose before the gate opened. Used once.
  const pending = useRef<{ code: string; language: Language }>(undefined)
  const testing = useRef<{ planner: ReturnType<typeof createPlanner> }>(undefined)
  const basis: Basis = {
    code,
    language,
    // An exercise always runs from its own start on the first field.
    farm: practice?.start ?? sim.farm,
    fieldId: practice ? 0 : sim.fieldId,
    file: library?.file,
    machineId: library?.machineId,
    programs: library?.programs,
    limits,
  }
  const latest = useRef(basis)
  latest.current = basis
  const halt = useCallback(() => {
    testing.current?.planner.dispose()
    testing.current = undefined
  }, [])
  useEffect(
    () => () => {
      request.current++
      halt()
    },
    [halt],
  )

  const drop = useCallback(() => {
    request.current++
    pending.current = undefined
    setPhase(undefined)
  }, [])

  const stopTest = useCallback(() => {
    if (!testing.current) return
    halt()
    setAnswer((a) =>
      a?.test && busy(a.test)
        ? { ...a, test: { ...a.test, status: a.test.result ? 'done' : 'stopped' } }
        : a,
    )
  }, [halt])

  const cancel = useCallback(() => {
    drop()
    stopTest()
  }, [drop, stopTest])

  // A test keeps running while the player looks at the field.
  function close() {
    if (gate && demo) setDeclined(true)
    drop()
    setGate(undefined)
    setVisible(false)
  }

  function clear() {
    halt()
    close()
    setAnswer(undefined)
    setMessage('')
    setDeclined(false)
  }

  // Tests the fix of `shown` on a copy of the farm. A failed fix gets one more
  // attempt from Gemini when `retry` is given.
  async function test(shown: Answer, retry?: Retry) {
    halt()
    const job = { planner: createPlanner() }
    testing.current = job
    const live = () => testing.current === job && sameBasis(basis, latest.current)
    let current = shown
    // Testing a second attempt again doesn't make it the first one.
    const again = shown.test?.retried && { retried: true }
    const update = (next: Omit<FixTest, 'basis'>) => {
      current = { ...current, test: { basis, ...next } }
      setAnswer(current)
    }
    const root = library?.programs.find((p) => p.name === library.file)
    if (root?.role === 'machine' && !library?.machineId) {
      halt()
      return update({
        ...again,
        status: 'unavailable',
        problem: `Link “${root.name}” to a machine to test this fix.`,
      })
    }
    update({ ...again, status: 'testing', retry })
    const check = createFixCheck(
      { ...basis, lastRun: historyFor(sim.lastRun?.(), library) },
      job.planner.plan,
      goal,
    )
    try {
      const first = await check(current.lesson)
      if (!live()) return
      if (first.passed || !retry) return update({ ...again, status: 'done', result: first })
      update({ status: 'retrying', result: first })
      let second
      try {
        second = await retry(first)
      } catch (e) {
        if (live())
          update({
            status: 'done',
            result: first,
            problem: e instanceof CoachError ? e.message : 'Gemini is unavailable.',
          })
        return
      }
      if (!live()) return
      const { target: _, ...rest } = current
      current = {
        ...rest,
        lesson: second.lesson,
        id: ++request.current,
        ...(second.target && { target: second.target }),
      }
      update({ status: 'testing', retried: true })
      const result = await check(second.lesson)
      if (live()) update({ status: 'done', result, retried: true })
    } catch {
      if (live())
        update({
          status: 'unavailable',
          retried: current.test?.retried,
          retry: current.test?.retry,
        })
    } finally {
      if (testing.current === job) {
        if (live()) halt()
        else stopTest()
      }
    }
  }

  const inspection = (
    sent: Pick<CoachInspection, 'rows' | 'hasImage' | 'hasHistory'> & Partial<CoachInspection>,
  ): CoachInspection => ({
    language,
    lines: code.split('\n').length,
    mode: practice ? 'practice' : demo ? 'demo' : 'farm',
    role: practice ? 'practice' : demo ? 'demo' : 'global',
    calledFiles: [],
    ...sent,
  })

  function display(
    lesson: Lesson,
    label: Answer['label'],
    {
      inspected,
      target,
      retry,
    }: { inspected?: CoachInspection; target?: CalledTarget; retry?: Retry } = {},
  ) {
    setHidden(false)
    setMessage('')
    const shown: Answer = {
      lesson,
      label,
      source: code,
      id: request.current,
      ...(target && { target }),
      ...(inspected && { inspected }),
    }
    if (label === 'Local hint') {
      halt()
      setAnswer(shown)
    } else void test(shown, retry)
  }

  const localHint = () =>
    practice ? practice.hint() : coachHint(sim, code, language, error, teach, library)

  // Describes the recorded request in coachDemo.ts, which included the end of
  // the run's log. Only the Python one had a field image.
  const displaySaved = (example: Lesson) =>
    display(example, 'Saved Gemini example', {
      inspected: inspection({
        rows: sim.farm.fields[0].rows.length,
        hasImage: demo && language === 'python',
        hasHistory: true,
      }),
    })

  function hint(example?: Lesson) {
    cancel()
    if (example) displaySaved(example)
    else display(localHint(), 'Local hint')
  }

  // On /debug a live diagnosis that doesn't happen leaves the saved example.
  function fallBack() {
    if (!demo) return
    setDeclined(true)
    if (answer && answer.source === code) return
    if (saved) displaySaved(saved)
    else display(localHint(), 'Local hint')
  }

  function askForAccess(access: CoachAccess) {
    pending.current = { code, language }
    setGate(access)
  }

  function practiceCall(practice: PracticeCoach) {
    const body = practice.request()
    const inspected = inspection({
      rows: practice.start.fields[0].rows.length,
      hasImage: false,
      hasHistory: body.attempt !== null,
    })
    return { body, targets: [] as CalledTarget[], inspected }
  }

  function guestDemoCall() {
    const body = guestRequest(sim.farm, language, code, error, sim.logs, sim.lastRun?.())
    const { run } = body
    const inspected = inspection({
      rows: run.rows.length,
      hasImage: false,
      hasHistory: !!(run.history || run.error),
    })
    return { body, inspected }
  }

  // Captures a frame, so call it only for a diagnosis the player asked for.
  function farmCall() {
    const image = sim.capture()
    const { request: body, targets } = diagnosis(sim, code, language, error, image, library)
    const inspected = inspection({
      ...(!demo && { role: body.context?.role ?? 'global' }),
      rows: sim.field.rows.length,
      calledFiles: body.context?.files?.map((f) => f.name) ?? [],
      hasImage: !!image,
      hasHistory: !!(historyFor(sim.lastRun?.(), library) || error),
    })
    return { body, targets, inspected }
  }

  // Reopening a lesson is local. Only a diagnosis request may capture a frame
  // or submit a script. `granted` continues such a request after the gate.
  async function open(diagnose = false, example?: Lesson, granted?: string) {
    if (sim.running || phase) return
    setVisible(true)
    // Edits make the previous lesson stale, but the player may still want to
    // read it. Replace it only on an explicit hint or a successful diagnosis.
    if (!diagnose && answer) return
    // /debug holds its example back until a live diagnosis falls through.
    if (!answer && !(demo && diagnose)) hint(example ?? saved)
    if (!diagnose && checkOnMount) return
    if (diagnose) stopTest()
    const id = ++request.current
    setPhase('checking')
    setMessage('')
    let asGuest = false
    try {
      // Guest scenarios have no cloud farm. Read the browser's current access.
      const known = playerSession ?? granted ?? (scenario ? undefined : (session ?? undefined))
      const access = await coachAccess(known, scenario).catch((e) => {
        // Another tab signed out. Only an open cloud farm depends on that login,
        // so elsewhere ask for the browser's current access instead.
        const signedOut = e instanceof CoachError && e.status === 401
        if (playerSession || !known || !signedOut || request.current !== id) throw e
        return coachAccess(undefined, scenario)
      })
      if (request.current !== id) return
      setGuestOffered(guestsLeft(access) > 0)
      if (!access) {
        setSession(null)
        if (diagnose) fallBack()
        setMessage('Live Gemini assistance is off.')
        return
      }
      const visitor = scenario && !access.player ? access.guest : undefined
      if (visitor?.confirmed && visitor.left > 0 && !tooLongForGuest) {
        if (!diagnose) return
        asGuest = true
        const { body, inspected } = practice ? practiceCall(practice) : guestDemoCall()
        setInspecting(inspected)
        setPhase('thinking')
        let again: string | undefined
        const lesson = await guestCoach(visitor.session, body, (token) => (again = token))
        if (id === request.current) {
          setGuestOffered(visitor.left > 1)
          setDeclined(false)
          const once = again
          display(lesson, 'Gemini', {
            inspected,
            retry: once
              ? async ({ error = '', after, failure }) => ({
                  lesson: await retryGuestCoach(
                    visitor.session,
                    practice
                      ? guestPracticeRetry(once, failure)
                      : guestRetry(once, error, after.stock.wheat),
                  ),
                })
              : undefined,
          })
        }
        return
      }
      if (!access.player || !access.confirmed) {
        setSession(undefined)
        if (diagnose) askForAccess(access)
        return
      }
      const token = access.player.session
      setSession(token)
      if (!diagnose) return
      const { body, targets, inspected } = practice ? practiceCall(practice) : farmCall()
      setInspecting(inspected)
      setPhase('thinking')
      let again: string | undefined
      const lesson = await coach(token, body, (offered) => (again = offered))
      const place = (lesson: Lesson) => {
        const target = targets.find((t) => t.name === lesson.file)
        if (lesson.file !== undefined && !target) throw Error('Unknown file')
        return { lesson, target }
      }
      const { target } = place(lesson)
      if (id === request.current) {
        setDeclined(false)
        const once = again
        display(lesson, 'Gemini', {
          inspected,
          target,
          retry: once
            ? async ({ failure }) =>
                place(
                  await retryCoach(token, {
                    retry: once,
                    failure: failure.slice(0, retryFailureLimit),
                  }),
                )
            : undefined,
        })
      }
    } catch (e) {
      if (id !== request.current) return
      setSession(undefined)
      // Another tab or other guests used up the allowance. Offer sign-in.
      if (
        asGuest &&
        e instanceof CoachError &&
        (e.reason === 'daily_limit' || e.reason === 'site_limit')
      ) {
        setGuestOffered(false)
        const access = await coachAccess(undefined, scenario).catch(() => null)
        if (id !== request.current) return
        if (access && !access.player && access.guest?.left === 0) return askForAccess(access)
      }
      if (diagnose) fallBack()
      setMessage(
        e instanceof CoachError
          ? e.status === 401 && playerSession
            ? 'Your sign-in changed. Back up unsaved changes, then reload and sign in again.'
            : e.status === 401 && scenario
              ? 'Your access changed. Select “Diagnose with Gemini” to try again.'
              : e.message
          : 'Gemini is unavailable.',
      )
    } finally {
      if (id === request.current) setPhase(undefined)
    }
  }

  const called =
    answer?.target && targetState(answer.target, library?.programs ?? [])
  const stale = answer && (answer.source !== code || !!called?.stale)
  const outdated = !!answer?.test && (sim.running || !sameBasis(answer.test.basis, basis))
  useEffect(() => {
    if (outdated) stopTest()
  }, [outdated, stopTest])
  const active = !sim.running && !stale && phase !== 'thinking' ? answer?.lesson : undefined
  const showRows = !!active?.rows.length && !hidden
  const { changeView } = sim
  useEffect(() => {
    if (showRows) changeView('rows')
  }, [showRows, answer?.id, changeView])
  return {
    visible,
    show: () => setVisible(true),
    close,
    answer,
    message,
    gate,
    phase,
    pendingInspection: phase === 'thinking' ? inspecting : undefined,
    stale,
    hidden,
    available: offered && session !== null,
    declined,
    guestOffered,
    practice: !!practice,
    tooLongForGuest,
    rows: hidden ? undefined : active?.rows,
    line: (!answer?.target && active?.line) || undefined,
    toggleRows: () => setHidden(!hidden),
    viewRows() {
      setHidden(false)
      changeView('rows')
      close()
    },
    dismissGate() {
      fallBack()
      pending.current = undefined
      setGate(undefined)
    },
    enable(token: string) {
      const asked = pending.current
      pending.current = undefined
      setGate(undefined)
      setSession(token)
      // Guests confirm with their own session. Any other one is an account.
      if (!gate || gate.player || gate.guest?.session !== token) setGuestOffered(false)
      if (asked && asked.code === code && asked.language === language && !sim.running)
        void open(true, saved, token)
      else {
        fallBack()
        setMessage('Gemini is ready. Select Diagnose with Gemini to share this run.')
      }
    },
    cancel,
    outdated,
    stopTest,
    // Tests the shown fix again on the farm as it is now.
    retest() {
      if (answer?.test && !stale && !sim.running && !phase)
        void test(answer, outdated ? undefined : answer.test.retry)
    },
    stop() {
      // Cancelling also stops a running test, so the example's has to start after.
      cancel()
      fallBack()
    },
    clear,
    hint,
    open,
  }
}
