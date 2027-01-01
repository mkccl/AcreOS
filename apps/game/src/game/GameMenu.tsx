import { useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { ArrowLeft } from 'lucide-react'
import { GameScreen } from '@/components/ui/game-screen'
import { cn } from '@/lib/utils'
import './simulation.css'
import './gameMenu.css'

export function GameMenu({
  title,
  back,
  backLabel = 'Back',
  navigation,
  context,
  className,
  contentRef,
  busy = false,
  children,
}: {
  title: string
  back: () => void
  backLabel?: string
  navigation?: ReactNode
  context?: ReactNode
  className?: string
  contentRef?: RefObject<HTMLElement | null>
  busy?: boolean
  children: ReactNode
}) {
  const heading = useId()
  const content = useRef<HTMLElement>(null)
  const scroll = contentRef ?? content
  useLayoutEffect(() => {
    const region = scroll.current
    if (!region) return
    region.scrollTop = 0
    const menu = region.closest('.gameMenu')
    menu?.querySelector('[aria-current="page"]')?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
    })
    // Moving between pages can remove the focused control while the menu stays open.
    if (document.activeElement === document.body)
      menu?.querySelector<HTMLButtonElement>('.menuReturn')?.focus({ preventScroll: true })
  }, [title, scroll])

  return (
    <GameScreen
      className={cn('app gameMenu', className)}
      aria-labelledby={heading}
      aria-busy={busy}
      back={() => !busy && back()}
    >
      <header className="menuHeader">
        <button type="button" disabled={busy} onClick={back} className="menuReturn">
          <ArrowLeft size={18} /> {backLabel}
        </button>
        <h1 aria-live="polite" id={heading}>
          {title}
        </h1>
        {context}
      </header>
      <div className="menuBody">
        {navigation}
        <section className="menuContent" ref={scroll} inert={busy} aria-labelledby={heading}>
          <article>{children}</article>
        </section>
      </div>
    </GameScreen>
  )
}
