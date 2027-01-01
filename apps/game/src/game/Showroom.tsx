import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Orbit, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react'
import { isHarvester } from './harvesters'
import type { ShopItem } from './shopScenes'
import type { createShopViewer } from './shopViewer'

type Viewer = ReturnType<typeof createShopViewer>

export function Showroom({
  item,
  name,
  step,
}: {
  item: ShopItem
  name: string
  step: (delta: number) => void
}) {
  return (
    <div className="showroom">
      {item === 'workspace' ? (
        <WorkspacePreview name={name} />
      ) : (
        <ModelPreview item={item} name={name} />
      )}
      <button aria-label="Previous item" onClick={() => step(-1)}>
        <ChevronLeft />
      </button>
      <button aria-label="Next item" onClick={() => step(1)}>
        <ChevronRight />
      </button>
    </div>
  )
}

function WorkspacePreview({ name }: { name: string }) {
  const [zoom, setZoom] = useState(false)
  return (
    <>
      <img className="workspaceArt" src="/shop/workspace.svg" alt={name} data-zoom={zoom} />
      <div className="shopCamera">
        <button aria-label={zoom ? 'Zoom out' : 'Zoom in'} onClick={() => setZoom(!zoom)}>
          {zoom ? <ZoomOut /> : <ZoomIn />}
        </button>
      </div>
    </>
  )
}

function ModelPreview({ item, name }: { item: Exclude<ShopItem, 'workspace'>; name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const viewer = useRef<Viewer | null>(null)
  const [view, setView] = useState<{ item: ShopItem; controls?: Viewer['controls'] }>()
  const controls = view?.item === item ? view.controls : undefined
  const ready = !!controls

  useEffect(() => {
    const element = canvas.current!
    const request = new AbortController()
    function fallback() {
      if (!request.signal.aborted) setView({ item })
    }
    async function show() {
      const { createShopViewer } = await import('./shopViewer')
      if (request.signal.aborted) return
      viewer.current ??= createShopViewer(element)
      const gl = element.getContext('webgl2')
      if (!gl || gl.isContextLost()) return fallback()
      await viewer.current.show(item, request.signal)
      if (request.signal.aborted) return
      if (gl.isContextLost()) return fallback()
      setView({ item, controls: viewer.current.controls })
    }
    element.addEventListener('webglcontextlost', fallback)
    setView(undefined)
    show().catch(fallback)
    return () => {
      element.removeEventListener('webglcontextlost', fallback)
      request.abort()
    }
  }, [item])

  useEffect(
    () => () => {
      viewer.current?.dispose()
      viewer.current = null
    },
    [],
  )

  return (
    <>
      {!ready && (
        <img
          src={(isHarvester(item) ? '/farm/harvesters/' : '/shop/') + item + '.webp'}
          alt={name}
        />
      )}
      <canvas
        ref={canvas}
        aria-label={
          name + ' 3D view. Use arrow keys to rotate, plus and minus to zoom, Home to reset.'
        }
        tabIndex={ready ? 0 : -1}
        aria-hidden={!ready}
        onKeyDown={(event) => {
          if (!controls || event.altKey || event.ctrlKey || event.metaKey) return
          switch (event.key) {
            case 'ArrowLeft':
              controls.rotateLeft(0.2)
              break
            case 'ArrowRight':
              controls.rotateLeft(-0.2)
              break
            case 'ArrowUp':
              controls.rotateUp(0.15)
              break
            case 'ArrowDown':
              controls.rotateUp(-0.15)
              break
            case '+':
            case '=':
              controls.dollyIn(0.8)
              break
            case '-':
              controls.dollyOut(0.8)
              break
            case 'Home':
              controls.reset()
              break
            default:
              return
          }
          event.preventDefault()
        }}
      />
      <small role="status">
        {ready ? (
          <>
            <Orbit /> Drag to rotate
          </>
        ) : view?.item === item ? (
          '3D unavailable'
        ) : (
          'Loading 3D…'
        )}
      </small>
      {ready && (
        <div className="shopCamera">
          <button aria-label="Zoom out" onClick={() => controls.dollyOut(0.8)}>
            <ZoomOut />
          </button>
          <button aria-label="Reset view" onClick={() => controls.reset()}>
            <RotateCcw />
          </button>
          <button aria-label="Zoom in" onClick={() => controls.dollyIn(0.8)}>
            <ZoomIn />
          </button>
        </div>
      )}
    </>
  )
}
