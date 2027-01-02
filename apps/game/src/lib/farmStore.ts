import {
  accountChannel,
  guest,
  maxSaveBytes,
  type AccountState,
  type DeveloperAction,
  type CloudSave,
  type Player,
} from './account.ts'
import {
  browserSaves,
  isCurrent,
  nextSlot,
  parseFarm,
  readFarm,
  writeFarm,
  type Farm,
  type Progress,
  type Slot,
} from './saves.ts'

class SaveConflict extends Error {}
// The request may or may not have reached the server. Trying again can succeed.
class SaveUnreachable extends Error {
  constructor() {
    super('Couldn’t reach your account. Check your connection and try again.')
  }
}

async function accountApi(method: string, session?: string, data?: unknown) {
  const body = JSON.stringify(data)
  if (body && new Blob([body]).size > maxSaveBytes) {
    throw Error('This farm exceeds the 5 MB cloud limit. Shorten its scripts and try again.')
  }
  const response = await fetch('/api/account', {
    method,
    body,
    headers: {
      'X-AcreOS': '1',
      ...(session && { 'X-AcreOS-Session': session }),
      ...(body && { 'Content-Type': 'application/json' }),
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null)
  if (response?.status === 409) {
    throw new SaveConflict('This slot changed on another tab or device. Reload to see the latest save.')
  }
  if (response?.status === 401) {
    if (method === 'DELETE') return
    throw Error('Your sign-in changed or expired. Reload and sign in again.')
  }
  if (response?.status === 403 && method === 'PATCH')
    throw Error('Developer access is unavailable. Reload to check your account.')
  if (response?.status === 413)
    throw Error(
      'Your 20 MB of cloud storage is full. Shorten scripts or delete another cloud farm in Load Game.',
    )
  if (response?.status === 400) throw Error('AcreOS couldn’t validate this save.')
  if (!response || response.status >= 500 || response.status === 408 || response.status === 429)
    throw new SaveUnreachable()
  if (!response.ok)
    throw Error('Couldn’t reach your account. Check your connection and try again.')
  return response.json().catch(() => {
    throw new SaveUnreachable()
  })
}

export async function loadAccount(): Promise<AccountState> {
  // A first visit can create a login cookie. A second tab must use that cookie
  // before requesting its Google challenge, especially just after signing out.
  const read = () => accountApi('GET')
  return navigator.locks ? navigator.locks.request(accountChannel, read) : read()
}
export const signIn = (credential: string): Promise<AccountState> =>
  accountApi('POST', undefined, { credential })
export const signOut = (player: Player): Promise<void> => accountApi('DELETE', player.session)

// A game keeps its own store for its entire lifetime. Cloud farms are only held in
// memory here, never in the guest slots or a shared browser cache.
export class FarmStore {
  readonly player: Player | null
  private readonly saves = new Map<Slot, Omit<CloudSave, 'slot'>>()
  // Updates whose outcome is unknown. Later attempts from the same revision share
  // the id, so the server accepts them even if an earlier attempt was stored.
  private readonly unconfirmed = new Map<Slot, { base: string; id: string; attempt: number }>()

  constructor(state: AccountState = guest) {
    this.player = state.player
    if (state.player) for (const save of state.saves) this.saves.set(save.slot, save)
  }

  slots = () => (this.player ? [...this.saves.keys()] : browserSaves.slots())

  cloudBytes() {
    let total = 0
    for (const { data } of this.saves.values()) total += new Blob([data]).size
    return total
  }

  read = (slot: Slot) => {
    if (!this.player) return readFarm(slot)
    const save = this.saves.get(slot)
    return save ? parseFarm(save.data) : null
  }

  checkpointDay(slot: Slot) {
    return this.saves.get(slot)?.checkpointDay
  }

  async developerAction(slot: Slot, action: DeveloperAction) {
    const current = this.saves.get(slot)
    if (!this.player?.developer || !current) throw Error('Developer access is unavailable.')
    const result = await accountApi('PATCH', this.player.session, {
      slot,
      revision: current.revision,
      action,
    })
    const updated = parseFarm(result.data)
    if (!updated.progress) throw Error('Missing farm progress.')
    this.saves.set(slot, {
      ...result,
      checkpointDay: action === 'checkpoint' ? updated.progress.farm.day : current.checkpointDay,
    })
    return updated
  }

  /** Saves a farm in a new slot and returns that slot. */
  async create(farm: Farm): Promise<Slot> {
    let slot = nextSlot(this.slots())
    try {
      await this.write(slot, null, farm)
    } catch (e) {
      if (!(e instanceof SaveConflict) || !this.player) throw e
      // Another device took this slot since the menu loaded.
      const account = await loadAccount()
      if (!account.player || account.player.session !== this.player.session) throw e
      slot = nextSlot([...this.slots(), ...account.saves.map((save) => save.slot)])
      await this.write(slot, null, farm)
    }
    return slot
  }

  write(slot: Slot, previous: Farm | null, farm: Farm | null): void | Promise<void> {
    if (!this.player) return writeFarm(slot, previous, farm)
    if (!isCurrent(slot, previous, this.read)) throw Error('Save changed')
    const current = this.saves.get(slot)
    const data = farm && JSON.stringify(farm)
    const revision = current?.revision ?? null
    const earlier = this.unconfirmed.get(slot)
    const retry = earlier?.base === revision ? earlier : undefined
    if (data === current?.data && !retry) return
    const write =
      revision !== null && (data || retry)
        ? {
            base: revision,
            id: retry?.id ?? crypto.randomUUID(),
            attempt: (retry?.attempt ?? 0) + 1,
          }
        : undefined
    const body = {
      slot,
      revision,
      farm,
      ...(write && { write: { id: write.id, attempt: write.attempt } }),
    }
    return accountApi('PUT', this.player.session, body).then(
      (result) => {
        this.unconfirmed.delete(slot)
        if (data)
          this.saves.set(slot, {
            data,
            revision: result.revision,
            checkpointDay: current?.checkpointDay,
          })
        else this.saves.delete(slot)
      },
      (e) => {
        if (write && e instanceof SaveUnreachable) this.unconfirmed.set(slot, write)
        throw e
      },
    )
  }
}

export type SaveStatus = 'saved' | 'saving' | { error: string }

const firstRetry = 2_000
const lastRetry = 30_000

// Drain one write at a time. While the server is replying, keep just the latest
// complete snapshot. A failure leaves it available for retry or recovery export.
export class FarmAutosave {
  latest: Farm
  pending: Progress | null = null
  private writing?: Promise<boolean>
  private retrying = false
  private failures = 0
  private retryTimer?: ReturnType<typeof setTimeout>
  private readonly store: FarmStore
  private readonly slot: Slot
  private readonly notify: (status: SaveStatus) => void

  constructor(store: FarmStore, slot: Slot, farm: Farm, notify: (status: SaveStatus) => void) {
    this.store = store
    this.slot = slot
    this.latest = farm
    this.notify = notify
  }

  async developerAction(action: DeveloperAction) {
    if (!(await this.flush())) throw Error('Resolve the save error in Settings first.')
    this.latest = await this.store.developerAction(this.slot, action)
    return this.latest.progress!.farm
  }

  /** Retries unreachable saves with growing delays until the returned function is called. */
  keepRetrying() {
    this.retrying = true
    if (this.failures) this.scheduleRetry()
    return () => {
      this.retrying = false
      clearTimeout(this.retryTimer)
    }
  }

  /** Tries again now if the last save failed because the server was unreachable. */
  reconnect() {
    if (this.failures && this.pending) void this.flush(true)
  }

  private scheduleRetry() {
    clearTimeout(this.retryTimer)
    if (!this.retrying) return
    const delay = Math.min(lastRetry, firstRetry * 2 ** (this.failures - 1))
    this.retryTimer = setTimeout(() => this.reconnect(), delay)
  }

  flush(background = false): Promise<boolean> {
    if (this.writing) return this.writing
    clearTimeout(this.retryTimer)
    const progress = this.pending
    if (!progress) return Promise.resolve(true)
    const next = { ...this.latest, progress }
    const saved = () => {
      this.writing = undefined
      this.latest = next
      this.failures = 0
      if (this.pending !== progress) return this.flush()
      this.pending = null
      this.notify('saved')
      return true
    }
    const failed = (e: unknown) => {
      this.writing = undefined
      if (e instanceof SaveUnreachable) {
        this.failures++
        this.scheduleRetry()
      } else this.failures = 0
      this.notify({ error: this.store.player ? (e as Error).message : 'This tab could not save.' })
      return false
    }
    try {
      const write = this.store.write(this.slot, this.latest, next)
      if (!write) return Promise.resolve(saved())
      // Background retries keep the error and its recovery options on screen.
      if (!background) this.notify('saving')
      this.writing = write.then(saved, failed)
      return this.writing
    } catch (e) {
      return Promise.resolve(failed(e))
    }
  }
}
