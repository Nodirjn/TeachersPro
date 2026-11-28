import assert from 'node:assert/strict'
import { test } from 'node:test'

import { blanks, cleanTyped, mergeTyped, slotLayout } from './slots.ts'

test('first letter of every word is given', () => {
  const layout = slotLayout('fashion show')
  assert.equal(
    layout
      .filter((s) => s.fixed)
      .map((s) => s.char)
      .join(''),
    'f s',
  )
  assert.equal(blanks(layout), 9)
})

test('hyphens and apostrophes are given and start a new part', () => {
  assert.equal(
    slotLayout('T-shirt')
      .filter((s) => s.fixed)
      .map((s) => s.char)
      .join(''),
    'T-s',
  )
  assert.equal(blanks(slotLayout("o'clock")), 4)
})

test('typed letters fill the gaps in order', () => {
  const layout = slotLayout('fashion show')
  assert.equal(mergeTyped(layout, 'ashionho'), 'fashion sho')
  assert.equal(mergeTyped(layout, 'ashionhow'), 'fashion show')
})

test('only letters are kept, never more than the gaps', () => {
  const layout = slotLayout('cat')
  assert.equal(cleanTyped('a t!x', layout), 'at')
})
