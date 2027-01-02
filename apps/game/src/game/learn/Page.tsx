import { useLayoutEffect, useRef, type ReactNode } from 'react'

/** A scrolling course page on the menu's sunset. */
export function Page({
  view,
  loaded = true,
  header,
  children,
}: {
  view: string
  /** False until saved progress was read. */
  loaded?: boolean
  header: ReactNode
  children: ReactNode
}) {
  const page = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    page.current?.scrollTo({ top: 0 })
  }, [view])
  return (
    <main className="app gameMenu learnPage" ref={page} data-view={view} aria-busy={!loaded}>
      <header className="learnHeader">{header}</header>
      <div className="learnBody">{children}</div>
    </main>
  )
}
