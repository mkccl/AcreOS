import assert from 'node:assert/strict'
import { test } from 'node:test'
import { workspaceWidthForKey } from '../src/game/workspaceKeys.ts'

const modifiers = { altKey: false, ctrlKey: false, metaKey: false }
function press(key: string, held: Partial<typeof modifiers> = {}, width = 880) {
  return workspaceWidthForKey({ key, ...modifiers, ...held }, width, 416, 1168)
}

test('the divider leaves Run and browser navigation shortcuts alone', () => {
  assert.equal(press('Enter', { ctrlKey: true }), undefined)
  assert.equal(press('Enter', { metaKey: true }), undefined)
  assert.equal(press('ArrowLeft', { altKey: true }), undefined)
  assert.equal(press('ArrowRight', { metaKey: true }), undefined)
})

test('plain divider keys resize the right pane within its bounds or reset it', () => {
  assert.equal(press('ArrowLeft'), 896)
  assert.equal(press('ArrowRight'), 864)
  assert.equal(press('ArrowLeft', {}, 1160), 1168)
  assert.equal(press('ArrowRight', {}, 420), 416)
  assert.equal(press('Home'), 416)
  assert.equal(press('End'), 1168)
  assert.equal(press('Enter'), 'reset')
})
