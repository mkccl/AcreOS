import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { FastForward, Sunset } from 'lucide-react'
import { PixelButton } from '@/components/ui/pixel-button'
import { money, type Farm } from './farm'
import { activeOffer, canDeliver } from './market'
import { paintSky, type NightFrame } from './overnight'
import './overnight.css'

type Props = {
  farm: Farm
  overnight?: (frame?: NightFrame) => void
  cancel: () => void
  review: () => void
  confirm: () => void
}

export function AdvanceDialog({ farm, overnight, cancel, review, confirm }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [playing, setPlaying] = useState(false)
  const due = farm.contract?.due === farm.day && activeOffer(farm)
  const finish = useEffectEvent(confirm)

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  useLayoutEffect(() => {
    if (!playing || !overnight) return
    const ctx = canvas.current!.getContext('2d')
    if (!ctx) return finish()
    const modal = dialog.current!
    const start = performance.now()
    let animation: number
    const tick = (now: number) => {
      const t = Math.max(0, (now - start) / 5500)
      if (t >= 1) return finish()
      const frame = paintSky(ctx, t, window.innerWidth / window.innerHeight)
      overnight(frame)
      modal.style.setProperty('--dawn', String(frame.dawn))
      modal.style.setProperty('--night', String(frame.night))
      modal.style.setProperty('--zoom', String(frame.zoom))
      animation = requestAnimationFrame(tick)
    }
    tick(start)
    return () => {
      cancelAnimationFrame(animation)
      overnight()
    }
  }, [playing, overnight])

  function advance() {
    if (overnight && !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      setPlaying(true)
    else confirm()
  }

  return (
    <dialog
      ref={dialog}
      className={playing ? 'overnight' : 'advanceDialog'}
      aria-labelledby="advance-title"
      onCancel={(event) => {
        event.preventDefault()
        if (playing) confirm()
        else cancel()
      }}
    >
      {playing ? (
        <>
          <canvas ref={canvas} aria-hidden="true" />
          <h2 id="advance-title">Day {farm.day + 1}</h2>
          <PixelButton autoFocus onClick={confirm}>
            <FastForward size={18} /> Skip
          </PixelButton>
        </>
      ) : (
        <div className="game-panel">
          <span className="pixel-label">
            <Sunset /> Day {farm.day}
          </span>
          <h2 id="advance-title">
            {overnight ? `Skip to day ${farm.day + 1}?` : 'End the last day?'}
          </h2>
          {due ? (
            <p>
              {due.name} is due today. You’ll miss the order and lose the {money(due.reward)} reward
              if you advance. You keep all your crops.
            </p>
          ) : (
            <p>Today’s shift will end. Scheduled scripts will run in the morning.</p>
          )}
          {due && (
            <PixelButton tone="primary" onClick={review}>
              {canDeliver(farm) ? 'Review delivery' : 'View order'}
            </PixelButton>
          )}
          <div className="panel-actions">
            <PixelButton onClick={cancel}>Cancel</PixelButton>
            <PixelButton tone={due ? 'danger' : 'primary'} onClick={advance}>
              {due ? 'Advance anyway' : 'Next day'}
            </PixelButton>
          </div>
        </div>
      )}
    </dialog>
  )
}
