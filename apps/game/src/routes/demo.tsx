import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import Game from '@/game/Game'
import { demoProgress } from '@/game/demo'
import { loadDraft, selectDraft } from '@/game/drafts'
import {
  addBundleToDemo,
  clearReviewedDemoScript,
  peekReviewedDemoScript,
  type SharedScript,
} from '@/game/scriptShare'
import { pageHead, publicPageMeta } from '@/lib/seo'
import type { Progress } from '@/lib/saves'

export const Route = createFileRoute('/demo')({
  head: () => pageHead(publicPageMeta.demo),
  component: Demo,
})

function initialDemoProgress(reviewed?: SharedScript): Progress {
  const base = demoProgress()
  if (!reviewed) return base
  if (reviewed.bundle) {
    try {
      return addBundleToDemo(base, reviewed.bundle)
    } catch {
      // The title screen checks this first. Fall back to the plain draft.
    }
  }
  const draft = loadDraft(selectDraft(base, reviewed.language, reviewed.code), reviewed.code)
  return { ...base, ...draft }
}

function Demo() {
  const navigate = useNavigate()
  const [staged] = useState(() => peekReviewedDemoScript())
  const [progress, setProgress] = useState(() => initialDemoProgress(staged?.script))
  const [round, setRound] = useState(0)

  useEffect(() => {
    if (staged) clearReviewedDemoScript(staged.id)
  }, [staged])

  return (
    <Game
      key={round}
      slot={null}
      save={{ name: 'Clover Steps', progress }}
      onExit={() => navigate({ to: '/' })}
      onRestartDemo={() => {
        setProgress(demoProgress())
        setRound(round + 1)
      }}
    />
  )
}
