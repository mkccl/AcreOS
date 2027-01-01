import { createFileRoute, Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minus,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { loadModels } from '@/components/models/catalog'
import { createViewer, type Viewer } from '@/components/models/viewer'
import { PixelButton } from '@/components/ui/pixel-button'
import { pageHead, publicPageMeta } from '@/lib/seo'
import '@/components/models/gallery.css'

export const Route = createFileRoute('/models')({
  head: () => pageHead(publicPageMeta.models),
  component: Gallery,
})

// Only collect paths. GLTFLoader fetches the original public assets.
const files = Object.keys(import.meta.glob('/public/models/**/*.{glb,gltf}')).map((path) =>
  path.slice('/public'.length),
)

function Gallery() {
  const [viewer, setViewer] = useState<Viewer>()
  const [error, setError] = useState('')
  const [category, setCategory] = useState('All')
  const [selected, setSelected] = useState<number>()

  useEffect(() => {
    let cancelled = false
    let current: Viewer | undefined
    loadModels(files)
      .then(({ models, failed }) => {
        if (cancelled) return
        current = createViewer(models)
        setViewer(current)
        if (failed.length) setError('Couldn’t load ' + failed.join(', '))
      })
      .catch(() => {
        if (!cancelled)
          setError('Couldn’t start the gallery. Check that WebGL 2 is enabled and reload.')
      })
    return () => {
      cancelled = true
      current?.dispose()
    }
  }, [])

  const items = viewer?.items ?? []
  const categories = ['All', ...new Set(items.map((model) => model.category))]
  const visible = items.filter((model) => category === 'All' || model.category === category)
  return (
    <main className="gallery">
      <div className="gallery-content">
        <header>
          <img src="/menu/acreos.svg" alt="AcreOS" width="148" />
          <Link className="pixel-button gap-2" to="/">
            <ArrowLeft size={20} /> Main menu
          </Link>
        </header>
        <h1>Model gallery</h1>
        {error && <p role="alert">{error}</p>}
        {!viewer && !error && <p role="status">Loading models…</p>}
        {viewer && (
          <>
            <div className="gallery-filters" role="group" aria-label="Filter by category">
              {categories.map((name) => (
                <PixelButton
                  key={name}
                  aria-pressed={name === category}
                  tone={name === category ? 'primary' : undefined}
                  onClick={() => setCategory(name)}
                >
                  {name}
                </PixelButton>
              ))}
              <span className="pixel-label" role="status">
                {visible.length} {visible.length === 1 ? 'model' : 'models'}
              </span>
            </div>
            <div className="model-grid">
              {visible.map((model, index) => (
                <PixelButton
                  className="model-card"
                  key={model.group.uuid}
                  aria-haspopup="dialog"
                  onClick={() => setSelected(index)}
                >
                  <img className="model-stage" src={model.image} alt="" />
                  <span className="model-label">
                    <span className="pixel-label">{model.category}</span>
                    {model.name}
                  </span>
                  <Maximize size={18} />
                </PixelButton>
              ))}
            </div>
            {selected !== undefined && (
              <Inspector
                viewer={viewer}
                model={visible[selected]}
                onStep={(step) => setSelected((selected + step + visible.length) % visible.length)}
                onClose={() => setSelected(undefined)}
              />
            )}
          </>
        )}
      </div>
    </main>
  )
}

interface InspectorProps {
  viewer: Viewer
  model: Viewer['items'][number]
  onStep: (step: number) => void
  onClose: () => void
}

function Inspector({ viewer, model, onStep, onClose }: InspectorProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const controls = useRef<ReturnType<Viewer['inspect']>>(null)

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  useEffect(() => {
    const view = viewer.inspect(model, stage.current!)
    controls.current = view
    return view.dispose
  }, [model, viewer])

  return (
    <dialog
      className="model-dialog"
      ref={dialog}
      aria-labelledby="model-title"
      onCancel={onClose}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return
        switch (event.key) {
          case 'ArrowLeft':
            controls.current?.rotate(0.2, 0)
            break
          case 'ArrowRight':
            controls.current?.rotate(-0.2, 0)
            break
          case 'ArrowUp':
            controls.current?.rotate(0, 0.2)
            break
          case 'ArrowDown':
            controls.current?.rotate(0, -0.2)
            break
          default:
            return
        }
        event.preventDefault()
      }}
    >
      <div className="game-panel">
        <header>
          <div aria-live="polite">
            <span className="pixel-label">
              {model.category} · {model.triangles.toLocaleString()} triangles
            </span>
            <h2 id="model-title">{model.name}</h2>
          </div>
          <PixelButton aria-label="Close preview" onClick={onClose}>
            <X />
          </PixelButton>
        </header>
        <div className="model-stage" ref={stage} />
        <footer>
          <PixelButton aria-label="Previous model" onClick={() => onStep(-1)}>
            <ChevronLeft />
          </PixelButton>
          <span>Drag to rotate · Scroll to zoom · Right-drag to pan</span>
          <div className="flex">
            <PixelButton aria-label="Zoom out" onClick={() => controls.current?.zoom(0.8)}>
              <Minus />
            </PixelButton>
            <PixelButton aria-label="Reset view" onClick={() => controls.current?.reset()}>
              <RotateCcw size={20} />
            </PixelButton>
            <PixelButton aria-label="Zoom in" onClick={() => controls.current?.zoom(1.25)}>
              <Plus />
            </PixelButton>
          </div>
          <PixelButton aria-label="Next model" onClick={() => onStep(1)}>
            <ChevronRight />
          </PixelButton>
        </footer>
      </div>
    </dialog>
  )
}
