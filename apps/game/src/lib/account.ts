import type { Slot } from './saves.ts'

export const accountChannel = 'acreos-account'
export type CloudSave = { slot: Slot; revision: string; data: string }
export type Player = { email: string; session: string; expiresAt: number }
export type AccountState =
  | { player: null; google: { clientId: string; nonce: string } | null }
  | { player: Player; saves: CloudSave[] }

export const guest: AccountState = { player: null, google: null }
export const maxSaveBytes = 5 * 1024 * 1024
