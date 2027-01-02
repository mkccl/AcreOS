import { slotArt, type Slot } from '@/lib/saves'

export function FarmLoading({
  slot,
  name,
  status = 'Opening farm…',
}: {
  slot: Slot
  name: string
  status?: string
}) {
  return (
    <div className="title-screen farm-loading">
      <div className="main-menu">
        <img className="wordmark" src="/menu/acreos.svg" alt="AcreOS" />
        <div className="game-panel" role="status">
          <img className="slot-art" src={slotArt(slot)} alt="" />
          <div className="slot-info">
            <span className="pixel-label">{status}</span>
            <span className="slot-title">{name}</span>
          </div>
          <div className="loading-track" aria-hidden="true" />
        </div>
      </div>
    </div>
  )
}
