import type { Slot } from './saves.ts'

export const accountChannel = 'acreos-account'
export type CloudSave = { slot: Slot; revision: string; data: string }
export type Player = { email: string; session: string; expiresAt: number; developer: boolean }
export const developerFunds = 50_000
export const developerUpgrades = ['turbo', 'sensor', 'greenhouse'] as const
export type DeveloperAction = 'funds' | 'refresh' | (typeof developerUpgrades)[number]
export type AccountState =
  | { player: null; google: { clientId: string; nonce: string } | null }
  | { player: Player; saves: CloudSave[] }

export const guest: AccountState = { player: null, google: null }
export const maxSaveBytes = 5 * 1024 * 1024
