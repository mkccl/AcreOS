import { useCallback, useEffect, useRef, useState } from 'react'
import { createPlanner } from '../playback'
import { adapt } from './adapt'
import {
  limits,
  type Assignment,
  type Help,
  type LearningRecord,
  type LearnRequest,
  type LearnService,
  type Proposal,
  type Source,
} from './types'

export type TrailStep =
  | { kind: 'design'; source: Source; again?: boolean }
  | {
      kind: 'test'
      candidate: number
      /** Simulator runs of the reference solution and of the learner's own script. */
      solution: number
      previous: number
      rejected?: string
    }

export type Adaptation = {
  status: 'idle' | 'working' | 'done' | 'failed'
  trail: TrailStep[]
  /** True while the learner is waiting for Gemini, not for the simulator. */
  waiting: boolean
  /** Undefined with status `done` means that the course is complete. */
  assignment?: Assignment
  error: string
}

const idle: Adaptation = { status: 'idle', trail: [], waiting: false, error: '' }
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Runs adapt() and keeps a readable trail of what Gemini and the simulator did. */
export function useAdaptation() {
  const [state, setState] = useState<Adaptation>(idle)
  const job = useRef<{ abort: AbortController; dispose: () => void }>(undefined)

  const stop = useCallback(() => {
    job.current?.abort.abort()
    job.current?.dispose()
    job.current = undefined
  }, [])
  useEffect(() => stop, [stop])

  const start = useCallback(
    async (records: readonly LearningRecord[], service?: LearnService) => {
      stop()
      const planner = createPlanner()
      const abort = new AbortController()
      const own = { abort, dispose: planner.dispose }
      job.current = own
      const live = () => job.current === own
      const previous = records.at(-1)?.code
      setState({
        ...idle,
        status: 'working',
        trail: service ? [] : [{ kind: 'design', source: 'builtin' }],
      })

      // The simulator answers in milliseconds. Show its steps one after another
      // so that they can be read, without holding up the work itself.
      let shown: Promise<unknown> = Promise.resolve()
      const show = (update: (state: Adaptation) => Adaptation, hold: number) => {
        shown = shown.then(() => {
          if (!live()) return
          setState(update)
          return sleep(hold)
        })
      }
      const add = (step: TrailStep, waiting = false) =>
        show((s) => ({ ...s, waiting, trail: [...s.trail, step] }), 450)
      const ran = (own: boolean) =>
        show((s) => {
          const test = s.trail.at(-1)
          if (test?.kind !== 'test') return s
          const count = own ? { previous: test.previous + 1 } : { solution: test.solution + 1 }
          return { ...s, trail: [...s.trail.slice(0, -1), { ...test, ...count }] }
        }, 220)
      const reject = (why: string) =>
        show((s) => {
          const last = s.trail.at(-1)
          if (last?.kind !== 'test') return s
          return { ...s, trail: [...s.trail.slice(0, -1), { ...last, rejected: why }] }
        }, 700)

      // Designs from Gemini that still need a test. Any other test is for the built-in designer.
      let untested = 0
      // Whether the trail already shows the test that the next run belongs to.
      let announced = false
      const count = <T extends Help | Proposal>(answer: T) => {
        untested = 'candidates' in answer ? answer.candidates.slice(0, limits.candidates).length : 0
        return answer
      }
      const watched: LearnService | undefined = service && {
        async ask<T extends Help | Proposal>(request: LearnRequest, signal?: AbortSignal) {
          const { answer, retry } = await service.ask<T>(request, signal)
          return { answer: count(answer), retry: retry && (async (why) => count(await retry(why))) }
        },
      }

      try {
        const assignment = await adapt(records, {
          service: watched,
          signal: abort.signal,
          plan(request) {
            if (!announced) {
              announced = true
              if (service) add({ kind: 'design', source: 'builtin', again: true })
              add({ kind: 'test', candidate: 0, solution: 0, previous: 0 })
            }
            ran(request.code === previous)
            return planner.plan(request)
          },
          onEvent(event) {
            if (event.stage === 'asking') add({ kind: 'design', source: 'gemini' }, true)
            else if (event.stage === 'retrying')
              add({ kind: 'design', source: 'gemini', again: true }, true)
            else if (event.stage === 'testing') {
              // The first run of the built-in designer adds its own step.
              if (untested-- <= 0) return
              announced = true
              add({ kind: 'test', candidate: event.candidate, solution: 0, previous: 0 })
            } else {
              announced = false
              reject(event.why)
            }
          },
        })
        show((s) => ({ ...s, status: 'done', waiting: false, assignment }), 0)
        await shown
      } catch (error) {
        if (live())
          setState((s) => ({
            ...s,
            status: 'failed',
            waiting: false,
            error: (error as Error).message || 'The simulator could not start.',
          }))
      } finally {
        planner.dispose()
        if (live()) job.current = undefined
      }
    },
    [stop],
  )

  const reset = useCallback(() => {
    stop()
    setState(idle)
  }, [stop])

  return { ...state, start, reset }
}
