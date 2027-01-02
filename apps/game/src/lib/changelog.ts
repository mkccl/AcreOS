import { changelog, type ChangelogEntry } from '../../../landing/src/changelog/entries.ts'

export const CHANGELOG_SEEN_KEY = 'acreos:changelog:v1:seen'

type ChangelogStorage = Pick<Storage, 'getItem' | 'setItem'>

function defaultStorage(): ChangelogStorage | undefined {
  try {
    return typeof globalThis.localStorage === 'object' ? globalThis.localStorage : undefined
  } catch {
    return undefined
  }
}

function readSeen(storage: ChangelogStorage): Set<string> | null {
  const raw = storage.getItem(CHANGELOG_SEEN_KEY)
  if (raw === null) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.filter((id) => typeof id === 'string')) : null
  } catch {
    return null
  }
}

export function markChangelogSeen(
  entries: readonly ChangelogEntry[] = changelog,
  storage = defaultStorage(),
) {
  try {
    storage?.setItem(CHANGELOG_SEEN_KEY, JSON.stringify(entries.map((entry) => entry.id)))
  } catch {
    // Without storage the changelog stays readable and shows no unread marker.
  }
}

// Seen entries are stored as a set of ids, so an entry merged later with an
// earlier date still counts as new. A first visit starts with everything read.
export function unreadChangelog(
  entries: readonly ChangelogEntry[] = changelog,
  storage = defaultStorage(),
): Set<string> {
  if (!storage) return new Set()
  let seen: Set<string> | null
  try {
    seen = readSeen(storage)
  } catch {
    return new Set()
  }
  if (!seen) {
    markChangelogSeen(entries, storage)
    return new Set()
  }
  return new Set(entries.filter((entry) => !seen.has(entry.id)).map((entry) => entry.id))
}
