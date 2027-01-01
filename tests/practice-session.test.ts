import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lessons, newSession, nextLesson } from '../src/game/practice/lessons.ts'
import { parseProgramFile, programFilename } from '../src/game/programFiles.ts'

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
  session[1].solved = true
  assert.equal(nextLesson(session, 1), 2)
  session[2].solved = true
  assert.equal(nextLesson(session, 2), 0)
  session[0].solved = true
  for (const index of session.keys()) assert.equal(nextLesson(session, index), undefined)
})

test('all practice starters can be downloaded and read as unassigned routines', () => {
  const files = new Set()
  for (const lesson of lessons) {
    assert.equal(lesson.check(lesson.start()).done, false)
    for (const language of ['python', 'typescript'] as const) {
      const code = lesson.starter[language]
      const name = programFilename({ name: lesson.title, language })
      assert.equal(files.has(name), false)
      files.add(name)
      assert.deepEqual(parseProgramFile(name, code), { filename: name, language, code })
    }
  }
})
