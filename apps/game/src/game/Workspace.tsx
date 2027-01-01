import { createContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { workspaceWidthForKey } from './workspaceKeys'

const widthKey = 'acreos:editorWidth'
const minWidth = 416
const minFieldWidth = 432

export const EditorMode = createContext({ advanced: false, toggle: () => {} })

export function Workspace({ children }: { children: ReactNode }) {
  const [advanced, setAdvanced] = useState(false)
  const [viewport, setViewport] = useState(0)
  const [preferred, setPreferred] = useState<number>()
  const [dragWidth, setDragWidth] = useState<number>()
  const drag = useRef<{ id: number; x: number; width: number }>(null)

  useLayoutEffect(() => {
    try {
      const saved = Number(localStorage.getItem(widthKey))
      if (Number.isFinite(saved) && saved >= minWidth) setPreferred(saved)
    } catch {
      // Storage can be unavailable in private browsing.
    }
    const measure = () => setViewport(window.innerWidth)
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  const maxWidth = Math.max(minWidth, viewport - minFieldWidth)
  const clamp = (value: number) => Math.max(minWidth, Math.min(maxWidth, Math.round(value)))
  const defaultWidth = advanced ? viewport * 0.58 : Math.min(viewport * 0.35, 640)
  const width = clamp(dragWidth ?? preferred ?? defaultWidth)

  function commit(value?: number) {
    setPreferred(value)
    try {
      if (value === undefined) localStorage.removeItem(widthKey)
      else localStorage.setItem(widthKey, String(value))
    } catch {
      // Keep the in-memory width.
    }
  }

  return (
    <aside
      className="workspace"
      id="workspace"
      style={{ width: viewport > 850 ? width : undefined }}
    >
      <div
        className="workspaceDivider"
        role="separator"
        aria-label="Script editor width"
        aria-controls="workspace"
        aria-orientation="vertical"
        aria-valuemin={minWidth}
        aria-valuemax={maxWidth}
        aria-valuenow={width}
        aria-valuetext={width + ' pixels'}
        tabIndex={0}
        title="Drag or use arrow keys to resize · Double-click to reset"
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0 || drag.current) return
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { id: event.pointerId, x: event.clientX, width }
        }}
        onPointerMove={(event) => {
          const start = drag.current
          if (start?.id === event.pointerId) setDragWidth(start.width + start.x - event.clientX)
        }}
        onPointerUp={(event) => {
          const start = drag.current
          if (start?.id === event.pointerId && start.x !== event.clientX)
            commit(clamp(start.width + start.x - event.clientX))
        }}
        onLostPointerCapture={(event) => {
          if (drag.current?.id !== event.pointerId) return
          drag.current = null
          setDragWidth(undefined)
        }}
        onDoubleClick={() => commit()}
        onKeyDown={(event) => {
          const next = workspaceWidthForKey(event, width, minWidth, maxWidth)
          if (next === undefined) return
          event.preventDefault()
          commit(next === 'reset' ? undefined : next)
        }}
      />
      <EditorMode.Provider value={{ advanced, toggle: () => setAdvanced(!advanced) }}>
        {children}
      </EditorMode.Provider>
    </aside>
  )
}
