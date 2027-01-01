import assert from 'node:assert/strict'
import { test } from 'node:test'

import { apiFor } from '../src/game/api.ts'
import {
  apiReferenceFor,
  apiTopics,
  entriesForTopic,
  type ApiTopic,
  copySnippet,
  countByKind,
  filterApiEntries,
  highlightMatches,
  suggestNamespaces,
} from '../src/game/apiSearch.ts'

test('apiReferenceFor derives all entries from apiFor in both Python and TypeScript without separator artifacts', () => {
  for (const language of ['python', 'typescript'] as const) {
    const source = apiFor(language)
    const parsed = apiReferenceFor(language)
    assert.equal(parsed.length, source.length)

    for (let i = 0; i < source.length; i++) {
      assert.equal(parsed[i].heading, source[i][0])
      assert.equal(parsed[i].description, source[i][1])
      assert.ok(parsed[i].snippets.length >= 1)
      for (const snippet of parsed[i].snippets) {
        assert.ok(snippet.length > 0)
        assert.ok(!snippet.includes('·'), `snippet should not contain middle dot: ${snippet}`)
        assert.ok(!snippet.includes('→'), `snippet should not contain arrow: ${snippet}`)
      }
    }
  }

  const pyRowState = apiReferenceFor('python').find((e) => e.heading.startsWith('RowState.Soil'))
  assert.ok(pyRowState)
  assert.equal(pyRowState.kind, 'enum')
  assert.equal(pyRowState.separator, ' → ')
  assert.deepEqual(pyRowState.snippets, [
    'RowState.Soil',
    'RowState.Tilled',
    'RowState.Growing',
    'RowState.Ripe',
  ])
})

test('search finds functions, properties and enums by partial name or description in the current language', () => {
  const py = apiReferenceFor('python')
  const ts = apiReferenceFor('typescript')

  // Partial command name in Python vs TypeScript
  const pyDrive = filterApiEntries(py, 'drive_to')
  assert.equal(pyDrive.length, 1)
  assert.ok(pyDrive[0].snippets.includes('tractor.drive_to_field()'))
  assert.ok(pyDrive[0].snippets.includes('tractor.park()'))

  const tsDrive = filterApiEntries(ts, 'driveTo')
  assert.equal(tsDrive.length, 1)
  assert.ok(tsDrive[0].snippets.includes('tractor.driveToField()'))

  // Language-specific filtering: Python print vs TypeScript console.log
  assert.equal(filterApiEntries(py, 'print').length, 1)
  assert.equal(filterApiEntries(ts, 'print').length, 0)
  assert.ok(
    filterApiEntries(ts, 'console.log').some(
      (e) => e.snippets[0] === 'console.log("Hello, farm!")',
    ),
  )
  assert.equal(filterApiEntries(py, 'console.log').length, 0)

  // Description search works across both languages
  for (const entries of [py, ts]) {
    const irrigation = filterApiEntries(entries, 'automatic watering')
    assert.equal(irrigation.length, 1)
    assert.ok(irrigation[0].snippets.includes('field.irrigation'))

    const refill = filterApiEntries(entries, '60 L')
    assert.ok(refill.length >= 1)
    assert.ok(refill[0].snippets.includes('tractor.fuel'))
  }

  // Multi-word query matches across name and description
  const dryCorn = filterApiEntries(ts, 'corn third night')
  assert.equal(dryCorn.length, 1)
  assert.deepEqual(dryCorn[0].snippets, ['Crop.Corn'])
})

test('exact and prefix command matches rank ahead of description-only matches', () => {
  const pyWater = filterApiEntries(apiReferenceFor('python'), 'water')
  assert.ok(pyWater.length >= 4)
  assert.ok(pyWater[0].snippets.includes('tractor.water(row)'))
  assert.ok(pyWater[1].snippets.includes('farm.water_use(Crop.Corn)'))
  assert.ok(pyWater[2].snippets.includes('row.needs_water'))

  const tsSensor = filterApiEntries(apiReferenceFor('typescript'), 'Gear.Sensor')
  assert.ok(tsSensor.length >= 1)
  assert.equal(tsSensor[0].snippets[0], 'farm.buy(Gear.Sensor)')
})

test('kind filters classify functions, properties and all game enums accurately', () => {
  const ts = apiReferenceFor('typescript')
  const functions = filterApiEntries(ts, '', 'function')
  const properties = filterApiEntries(ts, '', 'property')
  const enums = filterApiEntries(ts, '', 'enum')

  assert.ok(functions.some((e) => e.snippets.includes('tractor.workPair(row, Crop.Wheat)')))
  assert.ok(functions.every((e) => e.kinds.includes('function')))

  assert.ok(properties.some((e) => e.snippets.includes('row.needsWater')))
  assert.ok(properties.every((e) => e.kinds.includes('property')))

  // Every enum namespace is discoverable under the Enums filter with copyable values
  const allEnumTokens = new Set(enums.flatMap((e) => [...e.snippets, ...e.enumValues]))
  for (const token of [
    'RowState.Soil',
    'RowState.Ripe',
    'Crop.Wheat',
    'Crop.Corn',
    'Attachment.Seeder',
    'Attachment.Sprayer',
    'TractorModel.A84',
    'TractorModel.H180',
    'Gear.Sensor',
    'Gear.Silo',
  ]) {
    assert.ok(allEnumTokens.has(token), `expected enum filter to expose ${token}`)
  }

  // Cross-category count lets empty-state UI offer switching back to All
  const driveCounts = countByKind(ts, 'driveTo')
  assert.equal(driveCounts.all, 1)
  assert.equal(driveCounts.function, 1)
  assert.equal(driveCounts.property, 0)
  assert.equal(filterApiEntries(ts, 'driveTo', 'property').length, 0)
})

test('movement and interrupted planting are searchable in either language', () => {
  for (const language of ['python', 'typescript'] as const) {
    const entries = apiReferenceFor(language)
    const moves = filterApiEntries(entries, 'tractor.move', 'function')
    assert.ok(moves.some((entry) => entry.snippets.includes('tractor.move(Direction.Right)')))
    const [directions] = filterApiEntries(entries, 'direction.left', 'enum')
    assert.deepEqual(directions.enumValues, [
      'Direction.Right',
      'Direction.Left',
      'Direction.Down',
      'Direction.Up',
    ])
    assert.equal(filterApiEntries(entries, 'row.seed', 'property')[0].heading, 'row.seed')
    assert.ok(
      filterApiEntries(entries, 'position', 'property').some((entry) =>
        entry.snippets.includes('tractor.position'),
      ),
    )
  }
})

test('no-match recovery helpers suggest existing namespaces and highlight matches cleanly', () => {
  const suggestions = suggestNamespaces(apiReferenceFor('python'))
  assert.ok(suggestions.includes('tractor'))
  assert.ok(suggestions.includes('farm'))
  assert.ok(suggestions.includes('row'))
  assert.ok(suggestions.includes('field'))

  assert.deepEqual(highlightMatches('tractor.driveToField()', 'drive field'), [
    { text: 'tractor.', match: false },
    { text: 'drive', match: true },
    { text: 'To', match: false },
    { text: 'Field', match: true },
    { text: '()', match: false },
  ])

  // Overlapping tokens merge into a single highlighted segment
  assert.deepEqual(highlightMatches('tractor.work', 'tract actor'), [
    { text: 'tractor', match: true },
    { text: '.work', match: false },
  ])

  assert.deepEqual(highlightMatches('field.rows', ''), [{ text: 'field.rows', match: false }])
})

test('copySnippet uses navigator.clipboard, falls back to execCommand, and signals manual mode if both fail', async () => {
  let written = ''
  const direct = await copySnippet('tractor.park()', {
    clipboard: {
      async writeText(text) {
        written = text
      },
    },
  })
  assert.equal(direct, 'clipboard')
  assert.equal(written, 'tractor.park()')

  // Fallback to execCommand when clipboard.writeText rejects, restoring focus and cleaning up textarea
  let removed = false
  let restoredFocus = false
  let selectedText = ''
  const previousFocus = {
    focus() {
      restoredFocus = true
    },
  }
  const fakeArea = {
    value: '',
    style: { position: '', top: '', left: '', opacity: '' },
    setAttribute() {},
    focus() {},
    select() {
      selectedText = fakeArea.value
    },
    setSelectionRange() {},
    remove() {
      removed = true
    },
  }

  const fallback = await copySnippet('farm.wait(1)', {
    clipboard: {
      async writeText() {
        throw new Error('Permission denied')
      },
    },
    doc: {
      activeElement: previousFocus,
      body: {
        appendChild() {
          return fakeArea
        },
      },
      createElement() {
        return fakeArea
      },
      execCommand(command: string) {
        return command === 'copy'
      },
    } as unknown as Document,
  })
  assert.equal(fallback, 'fallback')
  assert.equal(selectedText, 'farm.wait(1)')
  assert.equal(removed, true)
  assert.equal(restoredFocus, true)

  // Manual fallback when both clipboard API and execCommand fail
  const manual = await copySnippet('Crop.Wheat', {
    clipboard: undefined,
    doc: {
      body: {
        appendChild() {
          return fakeArea
        },
      },
      createElement() {
        return fakeArea
      },
      execCommand() {
        return false
      },
    } as unknown as Document,
  })
  assert.equal(manual, 'manual')
})

test('topic navigation covers the full API and keeps cross-topic entries discoverable', () => {
  for (const language of ['python', 'typescript'] as const) {
    const entries = apiReferenceFor(language)
    const byTopic = (topic: ApiTopic) => entriesForTopic(entries, topic)
    const topics = Object.keys(apiTopics) as ApiTopic[]
    assert.deepEqual(new Set(topics.flatMap(byTopic)), new Set(entries))
    for (const topic of ['tractor', 'field'] as const) {
      assert.ok(byTopic(topic).some((entry) => entry.snippets.includes('tractor.clear(row)')))
    }
    assert.ok(byTopic('weather').some((entry) => entry.heading === 'farm.events'))
  }
})
