import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import {
  answerVariants,
  balancedRound,
  displayEnglish,
  distractors,
  findGap,
  irregularForms,
  inflectLike,
  isCorrectSpelling,
  mistakeWords,
  parseScope,
  prepareWord,
  type RawWord,
  type StatsMap,
  unitProgress,
} from './logic.ts'

/** Deterministic random numbers so tests are repeatable. */
function seeded(seed = 42) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

function parseCsv(text: string): RawWord[] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(cell)
      cell = ''
    } else if (c === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else if (c !== '\r') cell += c
  }
  if (cell || row.length) {
    row.push(cell)
    rows.push(row)
  }
  const [header, ...body] = rows
  return body.map((r, i) => {
    const o = Object.fromEntries(header.map((h, j) => [h.replace(/^﻿/, ''), r[j] ?? '']))
    return {
      id: i + 1,
      unit: Number(o.unit),
      english: o.english,
      uzbek: o.uzbek,
      pos: o.pos,
      definition: o.definition,
      example: o.example,
    }
  })
}

const csv = readFileSync(new URL('../../../content/vocab/enterprise3.csv', import.meta.url), 'utf8')
const words = parseCsv(csv).map(prepareWord)
const byEnglish = (english: string) => words.find((w) => w.english === english)!

test('display hides part-of-speech markers and verb forms but keeps sb/sth', () => {
  assert.equal(displayEnglish('suit (n)'), 'suit')
  assert.equal(displayEnglish('tear (tore - torn)'), 'tear')
  assert.equal(displayEnglish('light up (lit - lit)'), 'light up')
  assert.equal(displayEnglish('scared (of sb/sth)'), 'scared (of sb/sth)')
  assert.equal(displayEnglish('care about sb/sth'), 'care about sb/sth')
  assert.deepEqual(irregularForms('tear (tore - torn)'), ['tore', 'torn'])
})

test('answers do not require brackets or sb/sth', () => {
  assert.deepEqual(answerVariants('participate (in)'), ['participate'])
  assert.deepEqual(answerVariants('care about sb/sth'), ['care about'])
  assert.deepEqual(answerVariants('turn (a)round'), ['turn round', 'turn around'])
  assert.deepEqual(answerVariants('husband'), ['husband']) // "sb" inside a word is not a placeholder
  assert.ok(isCorrectSpelling('  Participate ', byEnglish('participate (in)')))
  assert.ok(isCorrectSpelling('turn around', byEnglish('turn (a)round')))
  assert.ok(!isCorrectSpelling('participat', byEnglish('participate (in)')))
})

test('every word has a non-empty answer', () => {
  for (const w of words) assert.ok(w.primary.length > 0, w.english)
})

test('gaps find inflected and irregular forms, and skip what is not there', () => {
  const tear = byEnglish('tear (tore - torn)')
  const gap = findGap(tear)
  if (gap) assert.match(gap.answer.toLowerCase(), /^(tear|tears|tearing|tore|torn)$/)
  assert.deepEqual(findGap(byEnglish('active')), {
    before: 'My grandmother is very ',
    answer: 'active',
    after: ' – she walks every day.',
  })
  assert.equal(findGap({ ...byEnglish('active'), example: 'Nothing here.' }), null)
  // A gap never cuts a longer word: "art" must not match inside "party".
  const art = findGap({ ...byEnglish('art'), example: 'We had a party.' })
  assert.equal(art, null)
})

test('most words can be used in Fill the Gap', () => {
  const usable = words.filter((w) => findGap(w)).length
  assert.ok(usable / words.length > 0.75, `${usable} of ${words.length}`)
})

test('distractors: same unit and part of speech first, never duplicates', () => {
  const target = byEnglish('active')
  const options = distractors(target, words, 3, (w) => w.uzbek, seeded())
  assert.equal(options.length, 3)
  for (const o of options) {
    assert.equal(o.unit, 1)
    assert.equal(o.posKey, 'adj')
    assert.notEqual(o.uzbek, target.uzbek)
  }
  assert.equal(new Set(options.map((o) => o.uzbek)).size, 3)
})

test('mixed rounds are balanced across units and do not repeat words', () => {
  const pool = words.filter((w) => w.unit >= 1 && w.unit <= 5)
  const round = balancedRound(pool, 30, {}, seeded())
  assert.equal(round.length, 30)
  assert.equal(new Set(round.map((w) => w.id)).size, 30)
  const perUnit = [1, 2, 3, 4, 5].map((u) => round.filter((w) => w.unit === u).length)
  assert.deepEqual(perUnit, [6, 6, 6, 6, 6])
})

test('a round longer than the pool repeats words instead of failing', () => {
  const pool = words.filter((w) => w.unit === 22).slice(0, 5)
  assert.equal(balancedRound(pool, 20, {}, seeded()).length, 20)
})

test('wrong words come back more often', () => {
  const pool = words.filter((w) => w.unit === 1)
  const stats: StatsMap = Object.fromEntries(pool.slice(0, 10).map((w) => [w.id, [2, 0, 2, 0]]))
  let hits = 0
  let total = 0
  for (let i = 0; i < 200; i++) {
    const round = balancedRound(pool, 20, stats, seeded(i + 1))
    hits += round.filter((w) => stats[w.id]).length
    total += 20
  }
  const expected = (10 / pool.length) * total
  assert.ok(hits > expected * 1.5, `${hits} vs ${expected}`)
})

test('mistakes list and unit progress', () => {
  const [a, b, c] = words
  const stats: StatsMap = { [a.id]: [3, 1, 2, 0], [b.id]: [5, 1, 4, 0], [c.id]: [4, 3, 1, 2] }
  assert.deepEqual(
    mistakeWords(words, stats).map((w) => w.id),
    [b.id, a.id],
  ) // c is mastered again
  assert.equal(unitProgress([a, b, c], stats), 100)
  assert.equal(unitProgress([a, b, c], {}), 0)
})

test('scopes', () => {
  assert.deepEqual(parseScope('unit:3'), { kind: 'unit', unit: 3 })
  assert.deepEqual(parseScope('mixed:1-5:30'), { kind: 'mixed', from: 1, to: 5, length: 30 })
  assert.equal(parseScope('mixed:5-1:30'), null)
  assert.deepEqual(parseScope('mistakes'), { kind: 'mistakes' })
})

test('distractors take the same form as the answer in the sentence', () => {
  const word = (english: string, pos = 'v') =>
    prepareWord({ id: 0, unit: 1, english, uzbek: '', pos, definition: '', example: '' })
  const whisper = word('whisper')
  assert.equal(inflectLike(whisper, 'whispered', word('realise')), 'realised')
  assert.equal(inflectLike(whisper, 'whispered', word('tear (tore - torn)')), 'tore')
  assert.equal(inflectLike(whisper, 'whispered', word('dig')), 'dug')
  assert.equal(inflectLike(whisper, 'whispered', word('stop')), 'stopped')
  assert.equal(inflectLike(whisper, 'whispering', word('make')), 'making')
  assert.equal(inflectLike(whisper, 'whispers', word('carry')), 'carries')
  assert.equal(
    inflectLike(
      word('look forward to sth/doing sth', 'phr'),
      'looking forward to',
      word('give up', 'phr'),
    ),
    'giving up',
  )
  assert.equal(inflectLike(word('film', 'n'), 'films', word('beach', 'n')), 'beaches')
  assert.equal(inflectLike(word('tear (tore - torn)'), 'torn', word('wear')), 'worn')
  assert.equal(inflectLike(word('active', 'adj'), 'active', word('bossy', 'adj')), 'bossy')
  assert.equal(inflectLike(whisper, 'Whispered', word('shout')), 'Shouted')
  assert.equal(
    inflectLike(word('in this way', 'phr'), 'In this way', word('let me know', 'phr')),
    'Let me know',
  )
})
