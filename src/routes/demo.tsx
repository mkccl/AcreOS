import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'

import Game from '@/game/Game'
import { demoProgress } from '@/game/demo'

export const Route = createFileRoute('/demo')({
  head: () => ({ meta: [{ title: 'Automation demo · AcreOS' }] }),
  component: Demo,
})

function Demo() {
  const navigate = useNavigate()
  const [progress, setProgress] = useState(demoProgress)
  const [round, setRound] = useState(0)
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
