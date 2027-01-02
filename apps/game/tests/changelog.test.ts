import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  changelog,
  changelogPages,
  type ChangelogEntry,
} from '../../landing/src/changelog/entries.ts'
import { CHANGELOG_SEEN_KEY, markChangelogSeen, unreadChangelog } from '../src/lib/changelog.ts'
import { publicPageMeta } from '../src/lib/seo.ts'

function memoryStorage(initial?: string) {
  const values = new Map<string, string>()
  if (initial !== undefined) values.set(CHANGELOG_SEEN_KEY, initial)
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  }
}

const entry = (id: string, date: string): ChangelogEntry => ({
  id,
  date,
  features: [{ text: id }],
})

test('changelog links point to public game pages', () => {
  const pages = new Set<string>(Object.values(publicPageMeta).map((page) => page.path))
  for (const page of changelogPages) assert.ok(pages.has(page), `${page} is a public page`)
})

test('only returning players see unread entries', () => {
  const storage = memoryStorage()
  const launch = [entry('launch', '2027-01-02')]
  assert.equal(unreadChangelog(launch, storage).size, 0)
  assert.equal(unreadChangelog(launch, storage).size, 0)

  const next = [entry('next', '2027-01-04'), ...launch]
  assert.deepEqual([...unreadChangelog(next, storage)], ['next'])
  markChangelogSeen(next, storage)
  assert.equal(unreadChangelog(next, storage).size, 0)

  const merged = [...next, entry('merged', '2027-01-03')]
  assert.deepEqual([...unreadChangelog(merged, storage)], ['merged'])
})

test('broken or blocked storage shows no unread entries', () => {
  for (const raw of ['{', '{}']) {
    const storage = memoryStorage(raw)
    assert.equal(unreadChangelog(changelog, storage).size, 0)
    assert.deepEqual(
      JSON.parse(storage.getItem(CHANGELOG_SEEN_KEY)!),
      changelog.map((item) => item.id),
    )
  }
  const fail = () => {
    throw new Error('blocked')
  }
  assert.equal(unreadChangelog(changelog, { getItem: fail, setItem: fail }).size, 0)
  assert.equal(unreadChangelog(changelog, { getItem: () => null, setItem: fail }).size, 0)
  markChangelogSeen(changelog, { getItem: fail, setItem: fail })
})
