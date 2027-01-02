import type { Program } from '../game/farm.ts'
import { languages } from '../game/language.ts'
import {
  disableSchedules,
  isCurrent,
  MAX_FARM_NAME,
  parseFarm,
  readFarm,
  writeFarm,
  type Farm,
  type Slot,
} from './saves.ts'

const FORMAT = 'acreos-farm-backup'
const VERSION = 1
// Browser storage holds about 5 million characters, so a playable farm fits.
export const MAX_BACKUP_BYTES = 5 * 1024 * 1024

const invalid = 'This backup is damaged or incomplete. Choose another file.'
const tooLarge = 'This file is too large for a farm backup. The limit is 5 MB.'

export function createBackup(slot: Slot, farm: Farm, read = readFarm) {
  let current = false
  try {
    current = isCurrent(slot, farm, read)
  } catch {
    // An unreadable save no longer matches the farm shown here.
  }
  if (!current) {
    throw new Error('This save changed in another tab. Reload the page, then download it again.')
  }
  return encodeBackup(farm)
}

function encodeBackup(farm: Farm) {
  const text = JSON.stringify({ format: FORMAT, version: VERSION, farm }, null, 2)
  if (new Blob([text]).size > MAX_BACKUP_BYTES) {
    throw new Error('This farm is over the 5 MB backup limit. Shorten its scripts and try again.')
  }
  return text
}

// This copy comes from the live editor after a failed autosave. Do not touch
// the slot, which may now contain a different farm in another tab.
export function recoveryBackup(farm: Farm) {
  const text = encodeBackup(farm)
  parseBackup(text)
  return text
}

export function backupFilename(farm: Farm) {
  const name = farm.name
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
  return `acreos-${name || 'farm'}-day-${farm.progress?.farm.day ?? 1}.json`
}

export async function readBackup(file: Blob) {
  // Check before reading so an oversized file never enters memory.
  if (file.size > MAX_BACKUP_BYTES) throw new Error(tooLarge)
  let text: string
  try {
    text = await file.text()
  } catch {
    throw new Error('Couldn’t read this file. Check that it is still available and try again.')
  }
  return parseBackup(text)
}

export function parseBackup(text: string): Farm {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('This file isn’t valid JSON. Choose a backup downloaded from AcreOS.')
  }
  if (data?.format !== FORMAT) {
    throw new Error('This isn’t an AcreOS backup. Choose a backup downloaded from AcreOS.')
  }
  if (!Number.isSafeInteger(data.version) || data.version < 1) throw new Error(invalid)
  if (data.version > VERSION) {
    throw new Error('This backup needs a newer version of AcreOS. Reload the page and try again.')
  }
  try {
    const { name, createdAt, lastPlayedAt, seed, events, progress } = parseFarm(
      JSON.stringify(data.farm),
    )
    if (name.length > MAX_FARM_NAME) throw new Error(invalid)
    return {
      name,
      createdAt,
      lastPlayedAt,
      ...(seed && { seed }),
      ...(events && { events }),
      ...(progress && { progress }),
    }
  } catch {
    throw new Error(invalid)
  }
}

export function prepareRestore(backup: Farm, keepSchedules: boolean): Farm {
  const { progress } = backup
  return {
    ...backup,
    // A fresh timestamp also stops a tab still playing the original from saving over this copy.
    lastPlayedAt: Date.now(),
    ...(progress && {
      progress: {
        ...progress,
        ...(!keepSchedules &&
          progress.farm.fleet && {
            farm: {
              ...progress.farm,
              fleet: Object.fromEntries(
                Object.entries(progress.farm.fleet).map(([id, { morning: _morning, ...log }]) => [
                  id,
                  log,
                ]),
              ),
            },
          }),
        ...(progress.programs &&
          !keepSchedules && { programs: disableSchedules(progress.programs, 'same') }),
      },
    }),
  }
}

export function restoreBackup(slot: Slot, backup: Farm, keepSchedules: boolean) {
  const farm = prepareRestore(backup, keepSchedules)
  try {
    writeFarm(slot, null, farm)
  } catch (e) {
    throw new Error(
      (e as Error).message === 'Save changed'
        ? 'Another tab just used that slot. Nothing was overwritten. Choose an empty slot.'
        : 'Couldn’t save this farm. Check that browser storage is available and has space, then try again.',
    )
  }
  return farm
}

type BackupScript = {
  title: string
  language: string
  code: string
  fields: string[]
  role?: Program['role']
  enabled?: boolean
}

/** Every piece of code in a backup, so the player can read it before restoring. */
export function backupScripts({ progress }: Farm): BackupScript[] {
  if (!progress) return []
  const { language = 'python', otherDrafts, programs = [], farm } = progress
  const drafts = [
    { language, draft: progress },
    ...Object.entries(otherDrafts ?? {}).map(([id, draft]) => ({
      language: id as keyof typeof languages,
      draft,
    })),
  ]
  return [
    ...programs.map((p) => ({
      title: p.name,
      language: languages[p.language ?? 'python'].name,
      code: p.code,
      fields: p.fields.map((id) => farm.fields[id].name),
      role: p.role,
      enabled: p.enabled,
    })),
    ...programs.flatMap((p) =>
      p.draft === undefined
        ? []
        : [
            {
              title: `Draft · ${p.name}`,
              language: languages[p.language ?? 'python'].name,
              code: p.draft,
              fields: [],
            },
          ],
    ),
    ...drafts.flatMap(({ language, draft }) => {
      const { name, file } = languages[language]
      return [
        { title: `Editor draft ${file}`, language: name, code: draft.code, fields: [] },
        { title: `Previous draft ${file}`, language: name, code: draft.backup, fields: [] },
      ].filter((s): s is typeof s & { code: string } => !!s.code?.trim())
    }),
  ]
}
