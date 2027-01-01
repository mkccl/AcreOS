import { useEffect, useRef, useState } from 'react'

import { PixelButton } from '@/components/ui/pixel-button'
import { MAX_FARM_NAME, slotLabel, type Farm, type Slot } from '@/lib/saves'

export type FarmAction =
  | { kind: 'create'; slot: Slot; farm: null }
  | { kind: 'rename' | 'delete'; slot: Slot; farm: Farm }

type DialogProps = {
  action: FarmAction
  onCancel: () => void
  onConfirm: (name: string) => void
  error: string | null
}

export function FarmDialog({ action, onCancel, onConfirm, error }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState(action.farm?.name ?? '')
  const deleting = action.kind === 'delete'
  const creating = action.kind === 'create'

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  return (
    <dialog
      ref={dialog}
      className="farm-dialog"
      aria-labelledby="dialog-title"
      onCancel={onCancel}
    >
      <form
        className="game-panel"
        onSubmit={(event) => {
          event.preventDefault()
          if (deleting || name.trim()) onConfirm(name.trim())
        }}
      >
        <span className="pixel-label">{slotLabel(action.slot)}</span>
        <h2 id="dialog-title">
          {deleting ? 'Delete save?' : creating ? 'New Game' : 'Rename farm'}
        </h2>
        {deleting ? (
          <p>
            All progress on <strong>{action.farm.name}</strong> will be permanently deleted.
          </p>
        ) : (
          <label>
            Farm name
            <input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Meadow Farm"
              required
              maxLength={MAX_FARM_NAME}
              autoComplete="off"
            />
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="panel-actions">
          <PixelButton type="button" onClick={onCancel}>
            Cancel
          </PixelButton>
          <PixelButton
            type="submit"
            tone={deleting ? 'danger' : 'primary'}
            disabled={!deleting && !name.trim()}
          >
            {deleting ? 'Delete' : creating ? 'Start Game' : 'Save name'}
          </PixelButton>
        </div>
      </form>
    </dialog>
  )
}
