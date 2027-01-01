import test from 'node:test'
import assert from 'node:assert/strict'
import { CompletionContext } from '@codemirror/autocomplete'
import { python } from '@codemirror/lang-python'
import { EditorState } from '@codemirror/state'
import { gameCompletions } from '../src/game/gameCompletions.ts'

test('typing part of a game value keeps its qualified completion and replaces just the prefix', () => {
  for (const [before, typed, expected] of [
    ['tractor.move(', 'Do', 'Direction.Down'],
    ['tractor.attach(', 'Se', 'Attachment.Seeder'],
    ['if row.state == ', 'So', 'RowState.Soil'],
    ['if tractor.tool != ', 'Ha', 'Attachment.Harvester'],
    ['if row.crop == ', 'Ca', 'Crop.Carrot'],
    ['if tractor.model == ', 'C', 'TractorModel.C65'],
    ['farm.buy(', 'Se', 'Gear.Sensor'],
  ]) {
    const state = EditorState.create({ doc: before + typed, extensions: [python()] })
    const result = gameCompletions(new CompletionContext(state, state.doc.length, false))
    assert.equal(result.from, before.length)
    assert.deepEqual(
      result.options.map((option) => option.label),
      [expected],
    )
  }
})
