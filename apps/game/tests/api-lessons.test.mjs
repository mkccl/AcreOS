import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { apiFor } from '../src/game/api.ts'
import { lessonsFor, rowProperties, searchLessons } from '../src/game/apiLessons.ts'
import { initial, plan, rowRoute, workRows } from '../src/game/farm.ts'

const lessons = lessonsFor('python')
const assets = new URL('../public/', import.meta.url)

test('each video lesson has a unique player, poster and game icon', () => {
  assert.equal(new Set(lessons.map(({ id }) => id)).size, lessons.length)
  for (const { id, icon } of lessons) {
    for (const path of [`guide/${id}.mp4`, `guide/${id}.jpg`, `menu/${icon}.svg`]) {
      assert.ok(existsSync(new URL(path, assets)), path)
    }
  }
})

test('search finds the displayed lessons by title, concept, property and advanced explanation', () => {
  const ids = (query) => searchLessons(lessons, query).map((lesson) => lesson.id)
  for (const lesson of lessons) assert.ok(ids(lesson.title).includes(lesson.id))
  assert.deepEqual(ids('WHEAT plant'), ['plant'])
  assert.deepEqual(ids('for loop'), ['resume'])
  assert.deepEqual(ids('advanced'), ['resume', 'wide'])
  assert.deepEqual(ids('row.seed'), ['resume'])
  assert.equal(ids('  ').length, lessons.length)
  for (const name of Object.values(rowProperties)) assert.ok(ids(name).includes('stage'))
})

for (const language of ['python', 'typescript']) {
  test(
    language + ' explanations use the game’s names and leave the implementation to the player',
    () => {
      const reference = apiFor(language)
      const names = reference.map(([name]) => name).join(' ')
      const videos = lessonsFor(language)
      for (const lesson of videos) {
        const copy = [lesson.description, lesson.concept, lesson.more?.explanation].join(' ')
        for (const [, token] of copy.matchAll(/`([^`]+)`/g)) {
          if (token.includes('.')) assert.ok(names.includes(token), token)
        }
        assert.doesNotMatch(copy, /\w+\.\w+\(/)
      }
      for (const [, text] of reference) assert.doesNotMatch(text, /\w+\.\w+\(/)
      const pair = language === 'python' ? 'tractor.work_pair' : 'tractor.workPair'
      assert.equal(searchLessons(videos, pair)[0].id, 'wide')
    },
  )
}

test('reaching three remaining sections from the left takes five moves', () => {
  const [finished] = lessons.find((lesson) => lesson.id === 'resume').more.sections
  const farm = initial()
  const field = farm.fields[0]
  field.tool = 'seeder'
  field.rows[0].state = 'tilled'
  field.rows[0].progress = { seed: 'wheat', sections: finished.map((n) => n - 1) }
  const inField = plan(farm, 'drive', '', 1).state.fields[0]
  assert.equal(inField.rows[0].progress.sections.length, 2)
  assert.deepEqual(rowRoute(inField), Array(5).fill('right'))
})

test('the wide pass diagram shows equal counts but ineligible rows', () => {
  const rows = lessons.find((lesson) => lesson.id === 'wide').more.sections
  const farm = plan(initial(), 'drive', '', 1).state
  const field = farm.fields[0]
  field.wide = true
  rows.forEach((finished, i) => {
    field.rows[i].progress = { sections: finished.map((n) => n - 1) }
  })
  assert.equal(rows[0].length, rows[1].length)
  assert.throws(() => workRows(farm, field, 0, 'wheat', true), /uneven rows/)
  field.rows[1].progress = field.rows[0].progress
  assert.deepEqual(workRows(farm, field, 0, 'wheat', true), [0, 1])
})
