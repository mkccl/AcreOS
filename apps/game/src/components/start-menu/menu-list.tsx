import { useEffect, useRef, type ReactNode } from 'react'

// Use native links and buttons so Tab, Enter, and assistive technology work
// alongside the game's arrow-key controls.
export function MenuList({
  children,
  onBack,
  dialogOpen = false,
  className,
}: {
  children: ReactNode
  onBack?: () => void
  dialogOpen?: boolean
  className: string
}) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (dialogOpen) return
    const element = list.current!
    function navigate(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return
      if (event.target !== document.body && !element.contains(event.target as Node)) return
      const items = Array.from(element.querySelectorAll<HTMLElement>('button:enabled, a[href]'))
      const index = Math.max(0, items.indexOf(document.activeElement as HTMLElement))
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const direction = event.key === 'ArrowDown' ? 1 : -1
        items[(index + direction + items.length) % items.length]?.focus()
      } else if (event.key === 'Enter' && event.target === document.body && !event.repeat) {
        event.preventDefault()
        items[0]?.click()
      } else if (event.key === 'Escape' && !event.repeat) {
        onBack?.()
      }
    }
    window.addEventListener('keydown', navigate)
    return () => window.removeEventListener('keydown', navigate)
  }, [dialogOpen, onBack])

  return (
    <div
      className={className}
      ref={list}
      onPointerMove={(event) => {
        if (event.pointerType !== 'mouse') return
        const target = (event.target as Element).closest<HTMLElement>('button:enabled, a[href]')
        if (target && target !== document.activeElement) target.focus({ preventScroll: true })
      }}
    >
      {children}
    </div>
  )
}
