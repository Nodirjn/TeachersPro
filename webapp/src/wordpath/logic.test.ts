import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  bareWord,
  gapQuestion,
  isCorrectSpelling,
  pickDistractors,
  quizEnUz,
  quizUzEn,
  reviewQuestions,
  type PathWord,
} from './logic.ts'

let seed = 1
const rng = () => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}

const w = (
  id: number,
  english: string,
  uzbek: string,
  topic: string,
  extra: Partial<PathWord> = {},
): PathWord => ({
  id,
  unit: 1,
  english,
  uzbek,
  topic,
  example: `I like the ${english}.`,
  gap: 'I like the ___.',
  gap_wrong: [],
  ...extra,
})

const pool = [
  w(1, 'cat', 'mushuk', 'Animals'),
  w(2, 'dog', 'it', 'Animals'),
  w(3, 'cow', 'sigir', 'Animals'),
  w(4, 'horse', 'ot', 'Animals'),
  w(5, 'bread', 'non', 'Food'),
  w(6, 'second (time)', 'soniya', 'Time', {
    gap: 'Wait one ___, please.',
    gap_wrong: ['minute', 'hour', 'day'],
  }),
  w(7, 'T-shirt', 'futbolka', 'Clothes'),
]

test('bareWord drops the bracketed note', () => {
  assert.equal(bareWord('second (time)'), 'second')
  assert.equal(bareWord('hello'), 'hello')
})

test('distractors come from the same topic first and never repeat the answer', () => {
  const wrong = pickDistractors(pool[0], pool, (x) => x.uzbek, 3, rng)
  assert.deepEqual([...wrong].sort(), ['it', 'ot', 'sigir'])
})

test('quiz questions have 4 different options and the right index', () => {
  for (const word of pool) {
    for (const q of [quizEnUz(word, pool, rng), quizUzEn(word, pool, rng)]) {
      assert.equal(q.options.length, 4)
      assert.equal(new Set(q.options).size, 4)
      assert.ok(q.answer >= 0)
    }
  }
  const q = quizUzEn(pool[5], pool, rng)
  assert.equal(q.options[q.answer], 'second')
})

test('gap questions use the curated wrong options', () => {
  const q = gapQuestion(pool[5], pool, rng)
  assert.equal(q.prompt, 'Wait one ___, please.')
  assert.deepEqual([...q.options].sort(), ['day', 'hour', 'minute', 'second'])
  assert.equal(q.options[q.answer], 'second')
  const fallback = gapQuestion(pool[0], pool, rng)
  assert.equal(fallback.options.length, 4)
})

test('dictation accepts case, punctuation and hyphen differences', () => {
  assert.ok(isCorrectSpelling(' Cat. ', pool[0]))
  assert.ok(isCorrectSpelling('t shirt', pool[6]))
  assert.ok(isCorrectSpelling('second', pool[5]))
  assert.ok(!isCorrectSpelling('cot', pool[0]))
  assert.ok(!isCorrectSpelling('', pool[0]))
})

test('review asks every word once', () => {
  const qs = reviewQuestions(pool.slice(0, 4), pool, rng)
  assert.deepEqual(qs.map((q) => q.word.id).sort(), [1, 2, 3, 4])
})
