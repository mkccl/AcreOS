import { useEffect, useRef, useState } from 'react'
import { useCopy } from '@/lib/useCopy'
import { cn } from '@/lib/utils'
import {
  CARD,
  PACKET,
  drawCard,
  drawLettering,
  drawPacket,
  loadArt,
  type Art,
  type PacketState,
} from './packetArt'
import { titleOf, type Achievement } from './achievements'
import { achievementUrl, pickedOn, shareLinks, type SharedDetails } from './achievementShare'
import './achievements.css'

// Redraw when the artwork arrives or what it shows changes.
function useArtwork(draw: (canvas: HTMLCanvasElement, art: Art) => void, deps: unknown[]) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  useEffect(() => {
    let alive = true
    loadArt().then(
      (art) => {
        if (!alive || !canvas.current) return
        draw(canvas.current, art)
        setState('ready')
      },
      (error) => {
        console.warn(error)
        if (alive) setState('failed')
      },
    )
    return () => {
      alive = false
    }
  }, deps)
  return [canvas, state] as const
}

const density = () => Math.min(3, Math.max(1, window.devicePixelRatio || 1))

// Decorative. The control or note beside a packet names the achievement.
export function Packet({
  achievement,
  state = 'earned',
  progress,
  width,
}: {
  achievement: Achievement
  state?: PacketState
  progress?: number
  width: number
}) {
  const [canvas] = useArtwork(
    (target, art) => {
      target.width = Math.round(width * density())
      target.height = Math.round((target.width * PACKET.height) / PACKET.width)
      const c = target.getContext('2d')!
      c.scale(target.width / PACKET.width, target.width / PACKET.width)
      drawPacket(c, art, achievement, state, progress)
    },
    [achievement, state, progress, width],
  )
  return <canvas ref={canvas} className="packetArt" aria-hidden="true" />
}

export function Lettering({
  achievement,
  line,
  size,
}: {
  achievement: Achievement
  line: 0 | 1
  size: number
}) {
  const [canvas] = useArtwork(
    (target) => {
      const scale = density()
      const measured = drawLettering(target.getContext('2d')!, achievement, line, size)
      target.width = Math.ceil(measured * scale)
      target.height = Math.ceil(size * scale)
      target.style.width = target.width / scale + 'px'
      const c = target.getContext('2d')!
      c.scale(scale, scale)
      drawLettering(c, achievement, line, size)
    },
    [achievement, line, size],
  )
  return <canvas ref={canvas} className="letteringArt" aria-hidden="true" />
}

const filename = (a: Achievement) => 'acreos-' + titleOf(a).toLowerCase().replace(/\W+/g, '-')

function useCard(achievement: Achievement, details: SharedDetails) {
  const { farm, seed } = details
  const when = pickedOn(details)
  const [canvas, state] = useArtwork(
    (target, art) => {
      const c = target.getContext('2d')!
      c.clearRect(0, 0, CARD.width, CARD.height)
      drawCard(c, art, achievement, { when, farm, seed })
    },
    [achievement, when, farm, seed],
  )
  const card = (
    <canvas
      ref={canvas}
      width={CARD.width}
      height={CARD.height}
      className={cn('shareCard', state)}
      role="img"
      aria-label={[
        'Share card: ' + titleOf(achievement) + '.',
        achievement.earned,
        [farm, when, seed && 'farm seed ' + seed].filter(Boolean).join(', '),
      ]
        .filter(Boolean)
        .join(' ')}
    />
  )
  return { canvas, state, card }
}

// The public page. The prerendered picture stands in until the card is drawn.
export function CardPicture({
  achievement,
  details,
  poster,
}: {
  achievement: Achievement
  details: SharedDetails
  poster: string
}) {
  const { card, state } = useCard(achievement, details)
  return (
    <div className="cardPicture">
      {state !== 'ready' && <img src={poster} alt="" width={CARD.width} height={CARD.height} />}
      {card}
    </div>
  )
}

export function ShareCard({
  achievement,
  details,
}: {
  achievement: Achievement
  details: SharedDetails
}) {
  const { canvas, state, card } = useCard(achievement, details)
  const url = achievementUrl(window.location.origin, achievement.id, details)
  const links = shareLinks(achievement, url)
  const [linkLabel, copyLink] = useCopy(url, 'Copy link')
  const [copied, setCopied] = useState<'copied' | 'blocked'>()
  useEffect(() => setCopied(undefined), [url])
  useEffect(() => {
    if (copied !== 'copied') return
    const timer = window.setTimeout(() => setCopied(undefined), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])

  function picture() {
    return new Promise<Blob>((resolve, reject) =>
      canvas.current!.toBlob(
        (blob) => (blob ? resolve(blob) : reject(Error('The card could not be saved.'))),
        'image/png',
      ),
    )
  }
  async function copy() {
    try {
      // Safari only accepts the promise itself, created during the click.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture() })])
      setCopied('copied')
    } catch {
      setCopied('blocked')
    }
  }
  async function save() {
    const file = URL.createObjectURL(await picture())
    const link = document.createElement('a')
    link.href = file
    link.download = filename(achievement) + '.png'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(file), 60_000)
  }

  return (
    <>
      {card}
      <div className="shareActions">
        <button className="primary" disabled={state !== 'ready'} onClick={() => void copy()}>
          {copied === 'copied' ? 'Copied' : 'Copy image'}
        </button>
        <button className="smallButton" disabled={state !== 'ready'} onClick={() => void save()}>
          Save image
        </button>
        <a className="smallButton" href={links.x} target="_blank" rel="noopener noreferrer">
          Post on X
        </a>
        <a className="smallButton" href={links.facebook} target="_blank" rel="noopener noreferrer">
          Facebook
        </a>
        <button className="smallButton" onClick={() => void copyLink()}>
          <span aria-live="polite">{linkLabel}</span>
        </button>
      </div>
      <p className="shareStatus" role="status">
        {state === 'failed'
          ? 'The card couldn’t load. Check your connection, then open this packet again.'
          : copied === 'blocked'
            ? 'This browser blocked copying images. Use Save image instead.'
            : copied === 'copied'
              ? 'Copied. Paste it into a post or a chat.'
              : ''}
      </p>
      {linkLabel === 'Copy it by hand' && (
        <input className="shareUrl" readOnly value={url} aria-label="Link to this card" />
      )}
    </>
  )
}
