export const PRACTICE_SOLVED_KEY = 'acreos:practice:v1:solved'

export type PracticeStorage = Pick<Storage, 'getItem' | 'setItem'>

function defaultStorage(): PracticeStorage | undefined {
  try {
    return typeof globalThis.localStorage === 'object' ? globalThis.localStorage : undefined
  } catch {
    return undefined
  }
}

export function loadSolved(
  validIds: readonly string[],
  storage?: Pick<Storage, 'getItem'>,
): Set<string> {
  const allowed = new Set(validIds)
  try {
    const store = storage ?? defaultStorage()
    const raw = store?.getItem(PRACTICE_SOLVED_KEY)
    if (!raw) return new Set()
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set()
    const solved = new Set<string>()
    for (const item of parsed) {
      if (typeof item === 'string' && allowed.has(item)) solved.add(item)
    }
    return solved
  } catch {
    return new Set()
  }
}

export function saveSolved(
  solved: Iterable<string>,
  validIds: readonly string[],
  storage?: Pick<Storage, 'setItem'>,
): boolean {
  const set = new Set(solved)
  const ordered = validIds.filter((id) => set.has(id))
  try {
    const store = storage ?? defaultStorage()
    if (!store) return false
    store.setItem(PRACTICE_SOLVED_KEY, JSON.stringify(ordered))
    return true
  } catch {
    return false
  }
}

export function rememberSolved(
  ids: string | Iterable<string>,
  validIds: readonly string[],
  storage?: PracticeStorage,
): { solved: Set<string>; persisted: boolean } {
  const solved = loadSolved(validIds, storage)
  const incoming = typeof ids === 'string' ? [ids] : ids
  for (const id of incoming) {
    if (validIds.includes(id)) solved.add(id)
  }
  const persisted = saveSolved(solved, validIds, storage)
  return { solved, persisted }
}
