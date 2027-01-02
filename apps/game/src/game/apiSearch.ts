import { apiFor, harvesterPointer } from './api.ts'
import type { Language } from './language.ts'
import type { FleetRole } from './machineExamples.ts'

export type ApiKind = 'function' | 'property' | 'enum'
export type ApiFilter = 'all' | ApiKind
export type CopyMethod = 'clipboard' | 'fallback' | 'manual'

export type ApiReferenceEntry = {
  id: string
  heading: string
  description: string
  kind: ApiKind
  kinds: ApiKind[]
  snippets: string[]
  separator: ' · ' | ' → '
  enumValues: string[]
  order: number
}

export type TextSegment = {
  text: string
  match: boolean
}

type ClipboardEnv = {
  clipboard?: Pick<Clipboard, 'writeText'>
  doc?: Document
}

const ENUM_MEMBER = /\b([A-Z][A-Za-z0-9]*)\.([A-Z][A-Za-z0-9]*)\b/g
const EXACT_ENUM = /^[A-Z][A-Za-z0-9]*\.[A-Z][A-Za-z0-9]*$/

function classifySnippet(snippet: string): ApiKind {
  if (snippet.includes('(')) return 'function'
  if (EXACT_ENUM.test(snippet)) return 'enum'
  return 'property'
}

function extractDocumentedEnums(description: string, snippets: readonly string[]): string[] {
  const existing = new Set(snippets)
  const grouped = new Map<string, string[]>()
  for (const match of description.matchAll(ENUM_MEMBER)) {
    const full = match[0]
    const namespace = match[1]
    if (existing.has(full)) continue
    const list = grouped.get(namespace) ?? []
    if (!list.includes(full)) list.push(full)
    grouped.set(namespace, list)
  }
  const values: string[] = []
  for (const members of grouped.values()) {
    if (members.length >= 2) values.push(...members)
  }
  return values
}

export function parseApiEntries(entries: ReadonlyArray<readonly string[]>): ApiReferenceEntry[] {
  return entries.map(([heading = '', description = ''], order) => {
    const separator: ' · ' | ' → ' = heading.includes(' → ') ? ' → ' : ' · '
    const snippets = heading
      .split(/\s*[·→]\s*/)
      .map((part) => part.trim())
      .filter(Boolean)
    const enumValues = extractDocumentedEnums(description, snippets)
    const kinds: ApiKind[] = []
    for (const snippet of snippets) {
      const k = classifySnippet(snippet)
      if (!kinds.includes(k)) kinds.push(k)
    }
    if (enumValues.length > 0 && !kinds.includes('enum')) kinds.push('enum')
    if (kinds.length === 0) kinds.push('property')

    return {
      id: heading,
      heading,
      description,
      kind: kinds[0],
      kinds,
      snippets,
      separator,
      enumValues,
      order,
    }
  })
}

const cache = new Map<string, ApiReferenceEntry[]>()

export function apiReferenceFor(
  language: Language,
  role?: FleetRole,
  practice = false,
): ApiReferenceEntry[] {
  const key = language + (role ?? (practice ? 'practice' : ''))
  let parsed = cache.get(key)
  if (!parsed) {
    // The pointer stays out of apiFor, so completions and the coach skip it.
    const entries = [...apiFor(language, role, practice)]
    const at = entries.findIndex(([heading]) => heading.startsWith('farm.harvest('))
    entries.splice(at < 0 ? entries.length : at + 1, 0, ...harvesterPointer(language, role))
    parsed = parseApiEntries(entries)
    cache.set(key, parsed)
  }
  return parsed
}

export function tokenizeQuery(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean)
}

function commandNames(item: string): string[] {
  // Keep the method name on chained calls such as machines.tractor().run(...).
  const withoutArgs = item
    .replace(/\([^)]*\)/g, '')
    .trim()
    .toLowerCase()
  const names = [withoutArgs]
  const dot = withoutArgs.lastIndexOf('.')
  if (dot !== -1 && dot < withoutArgs.length - 1) {
    names.push(withoutArgs.slice(dot + 1))
  }
  return names
}

function scoreEntry(
  entry: ApiReferenceEntry,
  tokens: readonly string[],
  fullQuery: string,
): number {
  const headingLower = entry.heading.toLowerCase()
  const descLower = entry.description.toLowerCase()
  const searchable = headingLower + ' ' + descLower

  for (const token of tokens) {
    if (!searchable.includes(token)) return 0
  }

  const targets = [...entry.snippets, ...entry.enumValues]
  const names = targets.flatMap(commandNames)
  const lowerTargets = targets.map((t) => t.toLowerCase())

  let score = 0
  for (const token of tokens) {
    if (names.some((name) => name === token) || lowerTargets.some((t) => t === token)) {
      score += 40
    } else if (
      names.some((name) => name.startsWith(token)) ||
      lowerTargets.some((t) => t.startsWith(token))
    ) {
      score += 30
    } else if (headingLower.includes(token) || lowerTargets.some((t) => t.includes(token))) {
      score += 20
    } else {
      score += 10
    }
  }

  if (fullQuery) {
    if (headingLower.includes(fullQuery)) score += 15
    else if (descLower.includes(fullQuery)) score += 8
  }
  return score
}

export function filterApiEntries(
  entries: readonly ApiReferenceEntry[],
  query: string,
  filter: ApiFilter = 'all',
): ApiReferenceEntry[] {
  const byKind =
    filter === 'all' ? entries : entries.filter((entry) => entry.kinds.includes(filter))
  const tokens = tokenizeQuery(query)
  if (tokens.length === 0) return [...byKind]

  const fullQuery = query.trim().toLowerCase()
  const ranked: Array<{ entry: ApiReferenceEntry; score: number }> = []
  for (const entry of byKind) {
    const score = scoreEntry(entry, tokens, fullQuery)
    if (score > 0) ranked.push({ entry, score })
  }
  ranked.sort((a, b) => b.score - a.score || a.entry.order - b.entry.order)
  return ranked.map((item) => item.entry)
}

export function countByKind(
  entries: readonly ApiReferenceEntry[],
  query: string,
): Record<ApiFilter, number> {
  const matched = filterApiEntries(entries, query, 'all')
  const counts: Record<ApiFilter, number> = {
    all: matched.length,
    function: 0,
    property: 0,
    enum: 0,
  }
  for (const entry of matched) {
    for (const kind of entry.kinds) counts[kind]++
  }
  return counts
}

export function suggestNamespaces(entries: readonly ApiReferenceEntry[], limit = 4): string[] {
  const freq = new Map<string, number>()
  for (const entry of entries) {
    for (const snippet of entry.snippets) {
      const match = /^([a-z][a-zA-Z0-9]*)\./.exec(snippet)
      if (match) {
        const ns = match[1]
        freq.set(ns, (freq.get(ns) ?? 0) + 1)
      }
    }
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([ns]) => ns)
}

export function highlightMatches(text: string, query: string): TextSegment[] {
  const tokens = tokenizeQuery(query)
  if (!text || tokens.length === 0) return [{ text, match: false }]

  const lower = text.toLowerCase()
  const spans: Array<[number, number]> = []
  for (const token of tokens) {
    let from = 0
    while (from < lower.length) {
      const idx = lower.indexOf(token, from)
      if (idx === -1) break
      spans.push([idx, idx + token.length])
      from = idx + token.length
    }
  }
  if (spans.length === 0) return [{ text, match: false }]

  spans.sort((a, b) => a[0] - b[0] || b[1] - a[1])
  const merged: Array<[number, number]> = [spans[0]]
  for (let i = 1; i < spans.length; i++) {
    const prev = merged[merged.length - 1]
    const curr = spans[i]
    if (curr[0] <= prev[1]) {
      prev[1] = Math.max(prev[1], curr[1])
    } else {
      merged.push(curr)
    }
  }

  const segments: TextSegment[] = []
  let cursor = 0
  for (const [start, end] of merged) {
    if (start > cursor) segments.push({ text: text.slice(cursor, start), match: false })
    segments.push({ text: text.slice(start, end), match: true })
    cursor = end
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), match: false })
  return segments
}

export async function copySnippet(text: string, env?: ClipboardEnv): Promise<CopyMethod> {
  const clipboard = env ? env.clipboard : globalThis.navigator?.clipboard
  if (clipboard?.writeText) {
    try {
      await clipboard.writeText(text)
      return 'clipboard'
    } catch {
      // Fall through to execCommand fallback.
    }
  }

  const doc = env ? env.doc : globalThis.document
  if (doc?.body && typeof doc.execCommand === 'function') {
    const previous = doc.activeElement as HTMLElement | null
    const area = doc.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.setAttribute('aria-hidden', 'true')
    area.style.position = 'fixed'
    area.style.top = '0'
    area.style.left = '-9999px'
    area.style.opacity = '0'
    doc.body.appendChild(area)
    try {
      area.focus?.({ preventScroll: true })
      area.select()
      area.setSelectionRange?.(0, text.length)
      if (doc.execCommand('copy')) return 'fallback'
    } catch {
      // Fall through to manual copy UI.
    } finally {
      area.remove()
      previous?.focus?.({ preventScroll: true })
    }
  }

  return 'manual'
}

// A combined entry can belong to more than one topic (e.g. row.perennial and tractor.clear).
export const apiTopics = {
  tractor: ['tractor', 'parking', 'spot'],
  harvester: ['harvester'],
  fleet: ['machine', 'job', 'machines', 'fields'],
  field: ['field', 'row', 'RowState'],
  crop: ['Crop', 'Product'],
  farm: ['farm', 'order'],
  weather: [
    'weather',
    'event',
    'FarmEvent',
    'farm.events',
    'farm.event_tonight',
    'farm.eventTonight',
    'farm.deliver_rush',
    'farm.deliverRush',
  ],
  scripts: ['memory', 'use', 'print', 'console'],
}

export type ApiTopic = keyof typeof apiTopics

export function entriesForTopic(entries: ApiReferenceEntry[], topic: ApiTopic) {
  return entries.filter((entry) =>
    entry.snippets.some((snippet) => {
      const [name] = snippet.split('(')
      const [namespace] = name.split('.')
      return apiTopics[topic].includes(namespace) || apiTopics[topic].includes(name)
    }),
  )
}
