import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  applySolved,
  lessonIds,
  lessons,
  newSession,
  nextLesson,
} from '../src/game/practice/lessons.ts'
import {
  loadSolved,
  PRACTICE_SOLVED_KEY,
  rememberSolved,
  saveSolved,
} from '../src/game/practice/progress.ts'
import { parseProgramFile, programFilename } from '../src/game/programFiles.ts'
import { parseFarm } from '../src/lib/saves.ts'

const slots = ['sprout', 'carrot', 'wheat']

test('switching practice drafts cannot change the starter, another exercise or a new session', () => {
  const first = newSession()
  const other = newSession()
  first[0].drafts.python = 'print(1)'
  first[0].solved = true
  assert.deepEqual(newSession(), other)
  assert.deepEqual(other[0].drafts, lessons[0].starter)
  assert.equal(first[0].drafts.typescript, other[0].drafts.typescript)
  assert.deepEqual(first.slice(1), other.slice(1))
  assert.equal(
    other.some((item) => item.solved),
    false,
  )
})

test('next exercise skips solved fields and wraps when a player starts out of order', () => {
  const session = newSession()
  assert.ok(lessons.length >= 11 && lessons.length <= 13)
  session[1].solved = true
  assert.equal(nextLesson(session, 1), 2)
  for (let i = 2; i < session.length; i++) session[i].solved = true
  assert.equal(nextLesson(session, session.length - 1), 0)
  session[0].solved = true
  for (const index of session.keys()) assert.equal(nextLesson(session, index), undefined)
})

test('all practice starters can be downloaded, validated as farms and read as unassigned routines', () => {
  const files = new Set<string>()
  const ids = new Set<string>()
  for (const lesson of lessons) {
    assert.equal(ids.has(lesson.id), false)
    ids.add(lesson.id)
    const farm = lesson.start()
    assert.equal(lesson.check(farm).done, false)
    const save = JSON.stringify({
      name: 'Practice',
      createdAt: 1,
      lastPlayedAt: 2,
      progress: { farm, code: '', speed: 5, follow: true },
    })
    assert.deepEqual(parseFarm(save).progress?.farm, JSON.parse(save).progress.farm)
    for (const language of ['python', 'typescript'] as const) {
      const code = lesson.starter[language]
      const name = programFilename({ name: lesson.title, language })
      assert.equal(files.has(name), false)
      files.add(name)
      assert.deepEqual(parseProgramFile(name, code), { filename: name, language, code })
    }
  }
})

test('practice progress persists across reloads without touching farm save slots', () => {
  const backing = new Map<string, string>()
  const storage = {
    getItem: (k: string) => backing.get(k) ?? null,
    setItem: (k: string, v: string) => {
      backing.set(k, v)
    },
  }

  assert.deepEqual([...loadSolved(lessonIds, storage)], [])
  const first = rememberSolved('fleet', lessonIds, storage)
  assert.equal(first.persisted, true)
  assert.deepEqual([...first.solved], ['fleet'])

  const second = rememberSolved('sections', lessonIds, storage)
  assert.equal(second.persisted, true)
  // Stored in canonical lesson order and never creates farm save slot keys.
  assert.deepEqual(JSON.parse(backing.get(PRACTICE_SOLVED_KEY)!), ['sections', 'fleet'])
  for (const slot of slots) assert.equal(backing.has(`acreos:save:v1:${slot}`), false)

  // Reloading hydrates a new session with saved progress via the shared helper.
  const hydrated = applySolved(newSession(), loadSolved(lessonIds, storage))
  assert.equal(hydrated[0].solved, true)
  assert.equal(hydrated[lessons.length - 1].solved, true)
  assert.equal(hydrated[1].solved, false)
})

test('practice progress ignores corrupt or unknown storage entries and survives blocked or full storage', () => {
  const corrupt = {
    getItem: () => '{not valid json',
  }
  assert.deepEqual([...loadSolved(lessonIds, corrupt)], [])

  const mixed = {
    getItem: () => JSON.stringify(['water', 'unknown-id', 42, 'water', 'quota']),
  }
  assert.deepEqual([...loadSolved(lessonIds, mixed)], ['water', 'quota'])

  const blocked = {
    getItem: () => {
      throw new DOMException('Blocked', 'SecurityError')
    },
    setItem: () => {
      throw new DOMException('Blocked', 'SecurityError')
    },
  }
  assert.deepEqual([...loadSolved(lessonIds, blocked)], [])
  assert.equal(saveSolved(['sections'], lessonIds, blocked), false)
  const memoryOnly = rememberSolved('sections', lessonIds, blocked)
  assert.equal(memoryOnly.persisted, false)
  assert.deepEqual([...memoryOnly.solved], ['sections'])

  const full = {
    getItem: () => JSON.stringify(['sections']),
    setItem: () => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError')
    },
  }
  const quotaHit = rememberSolved(['sections', 'water'], lessonIds, full)
  assert.equal(quotaHit.persisted, false)
  assert.deepEqual([...quotaHit.solved], ['sections', 'water'])

  // If storage recovers later, passing all in-memory solved IDs persists the earlier solve too.
  const recovered = new Map<string, string>()
  const retry = rememberSolved(['sections', 'water'], lessonIds, {
    getItem: (k: string) => recovered.get(k) ?? null,
    setItem: (k: string, v: string) => {
      recovered.set(k, v)
    },
  })
  assert.equal(retry.persisted, true)
  assert.deepEqual(JSON.parse(recovered.get(PRACTICE_SOLVED_KEY)!), ['sections', 'water'])
})
