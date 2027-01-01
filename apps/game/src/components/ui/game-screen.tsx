import { FocusScope } from '@react-aria/focus'
import { useEffect, useRef, type ComponentPropsWithoutRef } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'
import './game-screen.css'

// Keep the previous screen mounted at its measured size, including the field and editor.
// A page can also be opened from another menu, e.g. a shared script during a preview.
export function GameScreen({
  back,
  className,
  ...props
}: ComponentPropsWithoutRef<'main'> & { back: () => void }) {
  const page = useRef<HTMLElement>(null)
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      if (page.current?.matches(':has(~ .gamePage)')) return
      event.preventDefault()
      if (!event.repeat) back()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [back])

  const screen = (
    <FocusScope autoFocus contain restoreFocus>
      <main {...props} className={cn('gamePage', className)} ref={page} />
    </FocusScope>
  )
  return typeof document === 'undefined' ? screen : createPortal(screen, document.body)
}
