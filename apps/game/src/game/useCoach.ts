import { useCallback, useEffect, useRef, useState } from 'react'
import { coach, coachAccess, CoachError, guestCoach, type CoachAccess } from './coach'
import { targetState, type CalledTarget, type CoachLibrary } from './coachFiles'
import { coachHint, diagnosis } from './coachRequest'
import { guestCodeLimit, guestRequest } from './guestCoach'
import type { Language } from './language'
import type { Lesson } from './lesson'
import type { useSimulation } from './useSimulation'

type Answer = {
  lesson: Lesson
  source: string
  // Set when the lesson's line and fix belong to a called file.
  target?: CalledTarget
  label: 'Gemini' | 'Local hint' | 'Saved Gemini example'
  id: number
}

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
  }: {
    playerSession?: string
    checkOnMount?: boolean
    teach?: boolean
    library?: CoachLibrary
    // The /debug demo, where guests may ask for a few diagnoses.
    demo?: boolean
    // Saved response shown when a live diagnosis on /debug doesn't happen.
    example?: Lesson
  } = {},
) {
  const [visible, setVisible] = useState(false)
  const [gate, setGate] = useState<CoachAccess>()
  const [session, setSession] = useState<string | null>()
  // Only offer the demo’s live action when the server supports it.
  const [offered, setOffered] = useState(!checkOnMount)
  const [guestOffered, setGuestOffered] = useState(false)
  useEffect(() => {
    if (!checkOnMount) return
    let cancelled = false
    coachAccess(undefined, demo).then(
      (access) => {
        if (cancelled) return
        setOffered(!!access)
        setGuestOffered(!!access && !access.player && (access.guest?.left ?? 0) > 0)
      },
      () => {
        if (!cancelled) setOffered(false)
      },
    )
    return () => {
      cancelled = true
    }
  }, [checkOnMount, demo])
  const [phase, setPhase] = useState<'checking' | 'thinking'>()
  const [message, setMessage] = useState('')
  const [answer, setAnswer] = useState<Answer>()
  const [hidden, setHidden] = useState(false)
  // True once the player declined a live diagnosis or it failed for this run.
  const [declined, setDeclined] = useState(false)
  const request = useRef(0)
  // The run the player asked to diagnose before the gate opened. Used once.
  const pending = useRef<{ code: string; language: Language }>(undefined)
  useEffect(
    () => () => {
      request.current++
    },
    [],
  )

  const cancel = useCallback(() => {
    request.current++
    pending.current = undefined
    setPhase(undefined)
  }, [])

  function close() {
    if (gate && demo) setDeclined(true)
    cancel()
    setGate(undefined)
    setVisible(false)
  }

  function clear() {
    close()
    setAnswer(undefined)
    setMessage('')
    setDeclined(false)
  }

  function display(lesson: Lesson, label: Answer['label'], target?: CalledTarget) {
    setHidden(false)
    setMessage('')
    setAnswer({ lesson, label, source: code, id: request.current, ...(target && { target }) })
  }

  function hint(example?: Lesson) {
    cancel()
    if (example) display(example, 'Saved Gemini example')
    else display(coachHint(sim, code, language, error, teach, library), 'Local hint')
  }

  // On /debug a live diagnosis that doesn't happen leaves the saved example.
  function fallBack() {
    if (!demo) return
    setDeclined(true)
    if (!answer || answer.source !== code)
      display(
        saved ?? coachHint(sim, code, language, error, teach, library),
        saved ? 'Saved Gemini example' : 'Local hint',
      )
  }

  function askForAccess(access: CoachAccess) {
    pending.current = { code, language }
    setGate(access)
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
    const id = ++request.current
    setPhase('checking')
    setMessage('')
    let asGuest = false
    try {
      // /debug has no cloud farm, so it reads whichever access the browser has now.
      const access = await coachAccess(
        playerSession ?? granted ?? (demo ? undefined : (session ?? undefined)),
        demo,
      )
      if (request.current !== id) return
      if (!access) {
        setSession(null)
        if (diagnose) fallBack()
        setMessage('Live Gemini assistance is off.')
        return
      }
      const visitor = demo && !access.player ? access.guest : undefined
      if (visitor && visitor.confirmed && visitor.left > 0 && code.length <= guestCodeLimit) {
        if (!diagnose) return
        asGuest = true
        setPhase('thinking')
        const lesson = await guestCoach(
          visitor.session,
          guestRequest(sim.farm, language, code, error, sim.logs, sim.lastRun?.()),
        )
        if (id === request.current) {
          setDeclined(false)
          display(lesson, 'Gemini')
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
      setPhase('thinking')
      const { request: body, targets } = diagnosis(
        sim,
        code,
        language,
        error,
        sim.capture(),
        library,
      )
      const lesson = await coach(token, body)
      const target = targets.find((t) => t.name === lesson.file)
      if (lesson.file !== undefined && !target) throw Error('Unknown file')
      if (id === request.current) {
        setDeclined(false)
        display(lesson, 'Gemini', target)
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
        const access = await coachAccess(undefined, true).catch(() => null)
        if (id !== request.current) return
        if (access && !access.player && access.guest?.left === 0) return askForAccess(access)
      }
      if (diagnose) fallBack()
      setMessage(
        e instanceof CoachError
          ? e.status === 401 && playerSession
            ? 'Your sign-in changed. Back up unsaved changes, then reload and sign in again.'
            : e.status === 401 && demo
              ? 'Your access changed. Select “Diagnose with Gemini” to try again.'
              : e.message
          : 'Gemini is unavailable.',
      )
    } finally {
      if (id === request.current) setPhase(undefined)
    }
  }

  const called =
    answer?.target && targetState(answer.target, library?.programs ?? [], answer.lesson.code)
  const stale = answer && (answer.source !== code || !!called?.stale)
  const active = !sim.running && !stale && phase !== 'thinking' ? answer?.lesson : undefined
  const showRows = !!active?.rows.length && !hidden
  const { changeView } = sim
  useEffect(() => {
    if (showRows) changeView('rows')
  }, [showRows, answer, changeView])
  return {
    visible,
    show: () => setVisible(true),
    close,
    answer,
    message,
    gate,
    phase,
    stale,
    hidden,
    available: offered && session !== null,
    declined,
    guestOffered,
    tooLongForGuest: demo && code.length > guestCodeLimit,
    rows: hidden ? undefined : active?.rows,
    line: (!answer?.target && active?.line) || undefined,
    unsaved: !!called?.unsaved,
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
      if (asked && asked.code === code && asked.language === language && !sim.running)
        void open(true, saved, token)
      else {
        fallBack()
        setMessage('Gemini is ready. Select Diagnose with Gemini to share this run.')
      }
    },
    cancel,
    stop() {
      fallBack()
      cancel()
    },
    clear,
    hint,
    open,
  }
}
