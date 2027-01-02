import { useCallback, useEffect, useRef, useState } from 'react'
import { coach, coachAccess, CoachError, type CoachAccess } from './coach'
import { coachReport } from './coachReport'
import type { Language } from './language'
import { localLesson, type Lesson } from './lesson'
import type { useSimulation } from './useSimulation'

type Answer = {
  lesson: Lesson
  source: string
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
  }: { playerSession?: string; checkOnMount?: boolean; teach?: boolean } = {},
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

  function display(lesson: Lesson, label: Answer['label']) {
    setHidden(false)
    setMessage('')
    setAnswer({ lesson, label, source: code, id: request.current })
  }

  function hint(example?: Lesson) {
    cancel()
    if (example) display(example, 'Saved Gemini example')
    else display(localLesson(sim.farm, sim.fieldId, language, code, error, teach), 'Local hint')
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
      const lesson = await coach(token, {
        language,
        code,
        image: sim.capture(),
        report: coachReport(sim.farm, sim.field, error, sim.logs),
      })
      if (id === request.current) display(lesson, 'Gemini')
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

  const stale = answer && answer.source !== code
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
    line: active?.line || undefined,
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
