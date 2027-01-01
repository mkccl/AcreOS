import test from 'node:test'
import assert from 'node:assert/strict'
import { closeBrackets, CompletionContext, insertBracket } from '@codemirror/autocomplete'
import { javascript } from '@codemirror/lang-javascript'
import { python } from '@codemirror/lang-python'
import { EditorState } from '@codemirror/state'
import { farmCompletions, helperCompletions } from '../src/game/completions.ts'
import { gameCompletions } from '../src/game/gameCompletions.ts'
import { samplesFor } from '../src/game/scripts.ts'

test('typing part of a game value keeps its qualified completion and replaces just the prefix', () => {
  for (const [before, typed, ...expected] of [
    ['tractor.move(', 'Do', 'Direction.Down'],
    ['tractor.attach(', 'Se', 'Attachment.Seeder'],
    ['if row.state == ', 'So', 'RowState.Soil'],
    ['if tractor.tool != ', 'Ha', 'Attachment.Harvester'],
    ['if row.crop == ', 'Ca', 'Crop.Carrot', 'Crop.Canola'],
    ['if row.crop == ', 'SugarB', 'Crop.SugarBeet'],
    ['if tractor.model == ', 'C', 'TractorModel.C65'],
    ['if event.kind == ', 'Ga', 'FarmEvent.Gale'],
    ['farm.event_tonight(', 'Fr', 'FarmEvent.Frost'],
    ['farm.eventTonight(', 'Ru', 'FarmEvent.Rush'],
    ['farm.buy(', 'Se', 'Gear.Sensor'],
    ['farm.shortage(', 'Wh', 'Crop.Wheat'],
    ['farm.sow_by(', 'Ca', 'Crop.Carrot', 'Crop.Canola'],
    ['farm.sowing_need(', 'Wh', 'Crop.Wheat'],
    ['farm.sowingNeed(', 'Wh', 'Crop.Wheat'],
    ['farm.sowBy(', 'Co', 'Crop.Corn', 'Crop.Cotton'],
    ['farm.surplus(', 'Wh', 'Crop.Wheat'],
    ['farm.sell(', 'Wh', 'Crop.Wheat'],
    ['tractor.work_pair(field.rows[0], ', 'Ca', 'Crop.Carrot', 'Crop.Canola'],
  ]) {
    const state = EditorState.create({ doc: before + typed, extensions: [python()] })
    const result = gameCompletions(new CompletionContext(state, state.doc.length, false))
    assert.equal(result.from, before.length)
    assert.deepEqual(
      result.options.map((option) => option.label),
      expected,
    )
  }
})

function context(doc, language = 'python', pos = doc.length) {
  const syntax = language === 'python' ? python() : javascript({ typescript: true })
  const state = EditorState.create({
    doc,
    selection: { anchor: pos },
    extensions: [syntax, closeBrackets()],
  })
  return new CompletionContext(state, pos, false)
}

test('item arguments include products and crops, while recipes and rows keep their own namespaces', () => {
  for (const language of ['python', 'typescript']) {
    for (const call of [
      'stock',
      'surplus',
      'sell',
      'demand',
      'need',
      'price',
      'target',
      'unlocked',
      language === 'python' ? 'expiring_tonight' : 'expiringTonight',
    ]) {
      const prefix = 'farm.' + call + '('
      const result = gameCompletions(context(prefix + 'Fl', language))
      assert.equal(result.from, prefix.length)
      assert.deepEqual(
        result.options.map((o) => o.label),
        ['Product.Flour'],
      )
      assert.deepEqual(result.getMatch(result.options[0]), [8, 10])
      const wheat = gameCompletions(context(prefix + 'Wh', language))
      assert.deepEqual(
        wheat.options.map((o) => o.label),
        ['Crop.Wheat'],
      )
    }
    for (const [prefix, ns] of [
      ['farm.process(', 'Product'],
      ['farm.ship(', 'Crop'],
      ['farm.accept(', 'Buyer'],
      ['farm.supplied(', 'Buyer'],
      [language === 'python' ? 'farm.affordable_rows(' : 'farm.affordableRows(', 'Crop'],
      ['row.seed == ', 'Crop'],
    ]) {
      const result = gameCompletions(context(prefix, language))
      assert.ok(result.options.length > 0)
      assert.ok(result.options.every((o) => o.label.startsWith(ns + '.')))
    }
  }
})

test('farm globals complete in both languages and recover a transposed name', () => {
  for (const language of ['python', 'typescript']) {
    const complete = farmCompletions(language)
    const result = complete(context('x = tract', language))
    assert.equal(result.from, 4)
    const globals = result.options.map((o) => o.label)
    for (const name of ['tractor', 'farm', 'field']) assert.ok(globals.includes(name))
    assert.equal(globals.includes('console'), language === 'typescript')
    assert.ok(!globals.includes('row'))
    assert.equal(result.validFor('tractro'), false)
    const correction = complete(context('x = tractro', language))
    assert.equal(correction.filter, false)
    assert.equal(correction.options[0].label, 'tractor')
    for (const doc of ['unknown.tract', '"tract', language === 'python' ? '# tract' : '// tract']) {
      assert.equal(complete(context(doc, language)), null)
    }
  }
})

test('row suggestions follow the enclosing loop and indexed rows', () => {
  for (const [language, loop, property] of [
    ['python', 'for strip in field.rows:\n    ', 'needs_water'],
    ['python', 'for strip in field.rows[::2]:\n    ', 'needs_water'],
    ['typescript', 'for (const strip of field.rows) {\n  ', 'needsWater'],
  ]) {
    const complete = farmCompletions(language)
    const suggestion = (doc) => complete(context(doc, language))
    assert.equal(suggestion(loop + 'tractor.work(').options[0].label, 'strip')
    assert.equal(suggestion('tractor.work(').options[0].label, 'field.rows[0]')
    for (const [prefix, letter, expected] of [
      [loop + 'tractor.work(', 's', 'strip'],
      ['tractor.work(', 'f', 'field.rows[0]'],
    ]) {
      const result = suggestion(prefix + letter)
      assert.equal(result.from, prefix.length)
      assert.equal(result.options[0].label, expected)
    }
    for (const doc of [loop + 'strip.', 'field.rows[i].']) {
      assert.ok(suggestion(doc).options.some((o) => o.label === property))
    }
    assert.equal(suggestion('strip.'), null)
  }
})

test('row completions reach loops beyond the initial viewport of Farm manager', () => {
  for (const [language, loop] of [
    ['python', 'for strip in field.rows:\n    '],
    ['typescript', 'for (const strip of field.rows) {\n  '],
  ]) {
    const prefix = samplesFor(language)['Farm manager'] + '\n' + loop
    const complete = farmCompletions(language)
    const suggest = (text) => complete(context(prefix + text, language)).options
    assert.equal(suggest('tractor.weed(')[0].label, 'strip')
    assert.ok(suggest('strip.').some((option) => option.label === 'fertility'))
  }
})

test('method completions pair parentheses once and put the cursor in the argument slot', () => {
  for (const [doc, prefix, method, expected, cursor] of [
    ['tractor.att', 'att', 'attach', 'tractor.attach()', 15],
    ['tractor.att(tool)', 'att', 'attach', 'tractor.attach(tool)', 14],
    ['farm.del', 'del', 'deliver', 'farm.deliver()', 14],
    ['print(farm.pr, x)', 'farm.pr', 'price', 'print(farm.price(, x)', 17],
  ]) {
    const pos = doc.indexOf(prefix) + prefix.length
    const ctx = context(doc, 'python', pos)
    const result = farmCompletions('python')(ctx)
    const option = result.options.find((o) => o.label === method)
    const view = {
      state: ctx.state,
      dispatch(spec) {
        this.state = this.state.update(spec).state
      },
    }
    option.apply(view, option, result.from, pos)
    assert.equal(view.state.doc.toString(), expected)
    assert.equal(view.state.selection.main.head, cursor)
    if (expected === 'tractor.attach()') {
      const close = insertBracket(view.state, ')')
      assert.equal(close.state.doc.toString(), expected)
      assert.equal(close.state.selection.main.head, expected.length)
    }
  }
})

test('movement overloads appear once and the current row suggests progress', () => {
  for (const language of ['python', 'typescript']) {
    const complete = farmCompletions(language)
    const members = complete(context('tractor.', language)).options
    for (const method of ['move', 'work', 'park'])
      assert.equal(members.filter((option) => option.label === method).length, 1)
    assert.ok(
      complete(context('tractor.row.', language)).options.some((o) => o.label === 'completed'),
    )
  }
})

test('position and field size properties complete only under their own objects', () => {
  for (const language of ['python', 'typescript']) {
    const complete = farmCompletions(language)
    const labels = (doc) => complete(context(doc, language)).options.map((o) => o.label)
    assert.deepEqual(labels('tractor.position.is').sort(), [
      'column', 'isFirstRow', 'isLastRow', 'isRowEnd', 'isRowStart', 'row', 'tile',
    ])
    assert.deepEqual(labels('field.size.').sort(), ['columns', 'rows', 'tiles'])
    assert.ok(labels('tractor.').includes('position'))
    assert.ok(labels('field.').includes('size'))
    assert.ok(!labels('tractor.').includes('isRowStart'))
    assert.ok(!labels('tr').some((label) => label.includes('.')))
  }
})

test('workspace helper completions handle paired quotes and exact script names', () => {
  const name = 'North "early"'
  for (const language of ['python', 'typescript']) {
    for (const [before, after] of [
      ['use(', ')'],
      ['use(No', ')'],
      ['use("', '")'],
      ['use("No', '")'],
      ['use(', ''],
    ]) {
      const doc = before + after
      const result = helperCompletions(context(doc, language, before.length), [name])
      assert.equal(result.filter, false)
      const completed = doc.slice(0, result.from) + result.options[0].apply + doc.slice(result.to)
      assert.equal(completed, 'use(' + JSON.stringify(name) + ')')
    }
    assert.equal(helperCompletions(context('farm.use(', language), [name]), null)
    assert.equal(helperCompletions(context('use(', language)), null)
    const partial = helperCompletions(context('use("No")', language, 7), [name, 'East'])
    assert.deepEqual(partial.options.map((o) => o.label), [name])
  }
})
