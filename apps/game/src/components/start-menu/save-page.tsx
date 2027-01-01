import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { GameScreen } from '@/components/ui/game-screen'
import { PixelButton } from '@/components/ui/pixel-button'
import { cn } from '@/lib/utils'

export function SavePage({
  heading,
  back,
  busy = false,
  className,
  children,
}: {
  heading: string
  back: () => void
  busy?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <GameScreen
      className={cn('savePage', className)}
      aria-labelledby={heading}
      aria-busy={busy}
      back={() => !busy && back()}
    >
      <header>
        <PixelButton disabled={busy} onClick={back}>
          <ArrowLeft size={18} /> Back
        </PixelButton>
      </header>
      {children}
    </GameScreen>
  )
}
