import { useCallback, useEffect, useRef, useState } from 'react'
import { coach, coachAccess, CoachError, type CoachAccess } from './coach'
import { targetState, type CalledTarget, type CoachLibrary } from './coachFiles'
import { coachHint, diagnosis } from './coachRequest'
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
  }: {
    playerSession?: string
    checkOnMount?: boolean
    teach?: boolean
    library?: CoachLibrary
  } = {},
) {
  const [visible, setVisible] = useState(false)
  const [gate, setGate] = useState<CoachAccess>()
  const [session, setSession] = useState<string | null>()
  // Only offer the demo’s live action when the server supports it.
  const [offered, setOffered] = useState(!checkOnMount)
  useEffect(() => {
    if (!checkOnMount) return
    let cancelled = false
    coachAccess().then(
      (access) => {
        if (!cancelled) setOffered(!!access)
      },
      () => {
        if (!cancelled) setOffered(false)
      },
    )
    return () => {
      cancelled = true
    }
  }, [checkOnMount])
  const [phase, setPhase] = useState<'checking' | 'thinking'>()
  const [message, setMessage] = useState('')
  const [answer, setAnswer] = useState<Answer>()
  const [hidden, setHidden] = useState(false)
  const request = useRef(0)
  useEffect(
    () => () => {
      request.current++
    },
    [],
  )

  const cancel = useCallback(() => {
    request.current++
    setPhase(undefined)
  }, [])

  function close() {
    cancel()
    setGate(undefined)
    setVisible(false)
  }

  function clear() {
    close()
    setAnswer(undefined)
    setMessage('')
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

  // Reopening a lesson is local. Only a diagnosis request may capture a frame
  // or submit a script, even after sign-in or confirmation.
  async function open(diagnose = false, example?: Lesson) {
    if (sim.running || phase) return
    setVisible(true)
    // Edits make the previous lesson stale, but the player may still want to
    // read it. Replace it only on an explicit hint or a successful diagnosis.
    if (!diagnose && answer) return
    if (!answer) hint(example)
    if (!diagnose && checkOnMount) return
    const id = ++request.current
    setPhase('checking')
    setMessage('')
    try {
      const access = await coachAccess(playerSession ?? session ?? undefined)
      if (request.current !== id) return
      if (!access) {
        setSession(null)
        setMessage('Live Gemini assistance is off.')
        return
      }
      if (!access.player || !access.confirmed) {
        setSession(undefined)
        if (diagnose) setGate(access)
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
      if (id === request.current) display(lesson, 'Gemini', target)
    } catch (e) {
      if (id !== request.current) return
      setSession(undefined)
      setMessage(
        e instanceof CoachError
          ? e.status === 401 && playerSession
            ? 'Your sign-in changed. Back up unsaved changes, then reload and sign in again.'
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
    rows: hidden ? undefined : active?.rows,
    line: (!answer?.target && active?.line) || undefined,
    unsaved: !!called?.unsaved,
    toggleRows: () => setHidden(!hidden),
    viewRows() {
      setHidden(false)
      changeView('rows')
      close()
    },
    dismissGate: () => setGate(undefined),
    enable(token: string) {
      setGate(undefined)
      setSession(token)
      setMessage('Gemini is ready. Select Diagnose with Gemini to share this run.')
    },
    cancel,
    clear,
    hint,
    open,
  }
}
