import type { Crop, Season } from '../game/crops.ts'
import type { Slot } from './saves.ts'

export const accountChannel = 'acreos-account'
export type CloudSave = { slot: Slot; revision: string; data: string; checkpointDay?: number }
export type Player = { email: string; session: string; expiresAt: number; developer: boolean }
export const developerFunds = 50_000
export const developerUpgrades = ['turbo', 'sensor', 'greenhouse'] as const
export const presets = ['fresh', 'early', 'mid', 'late', 'stress'] as const
export type Preset = (typeof presets)[number]
export type DeveloperAction =
  | 'funds'
  | 'refresh'
  | (typeof developerUpgrades)[number]
  | 'checkpoint'
  | 'restore'
  | 'reset'
  | 'unlock'
  | 'buyers'
  | 'expand'
  | 'grow'
  | 'clear'
  | 'finish'
  | 'fuel'
  | 'shift'
  | { preset: Preset }
  | { balance: number }
  | { crop: Crop }
  | { days: 1 | 7 | 30 }
  | { season: Season }
  | { weather: 'rain' | 'frost' | 'gale' }
export type AccountState =
  | { player: null; google: { clientId: string; nonce: string } | null }
  | { player: Player; saves: CloudSave[] }

export const guest: AccountState = { player: null, google: null }
export const maxSaveBytes = 5 * 1024 * 1024
// One budget for all of an account's farms. The number of farms is unlimited.
export const maxCloudBytes = 20 * 1024 * 1024
