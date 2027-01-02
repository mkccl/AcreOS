import { useCallback, useEffect, useMemo, useState } from 'react'
import { confirmAge, learnService, loadAccess } from './client'
import type { LearnAccess, LearnService } from './types'

export type Gemini = {
  /** Undefined while the server is being asked. Null when live Gemini is off. */
  access: LearnAccess | null | undefined
  /** Present when the learner agreed and has calls left. */
  service?: LearnService
  /** True until the learner has agreed or declined. Only while Gemini is available. */
  undecided: boolean
  accept: () => Promise<void>
  decline: () => void
  /** Reads the number of calls left. */
  refresh: () => void
}

export function useGemini(
  choice: 'on' | 'off' | undefined,
  choose: (choice: 'on' | 'off') => void,
): Gemini {
  const [access, setAccess] = useState<LearnAccess | null>()
  const refresh = useCallback(() => {
    loadAccess().then(setAccess, () => setAccess(null))
  }, [])
  useEffect(refresh, [refresh])

  const active = !!access && access.confirmed && access.left > 0 && choice === 'on'
  // The service only depends on the session, so a new count does not restart anything.
  const session = access?.session
  const service = useMemo(
    () => (active && access ? learnService(access) : undefined),
    [active, session],
  )

  return {
    access,
    service,
    undecided: !!access && access.left > 0 && choice !== 'off' && !active,
    async accept() {
      if (!access) return
      setAccess(access.confirmed ? access : await confirmAge(access))
      choose('on')
    },
    decline: () => choose('off'),
    refresh,
  }
}
