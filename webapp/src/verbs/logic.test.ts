import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { accepted, norm, type VerbData } from './logic.ts'
import { makeQuestion, type Kind } from './questions.ts'

const data = JSON.parse(
  readFileSync(new URL('../../../content/verbs/irregular.json', import.meta.url), 'utf8'),
) as VerbData
const all = data.verbs

test('accepted spellings and comparison', () => {
  const learn = all.find((v) => v.id === 'learn')!
  assert.deepEqual(accepted(learn, 'v2'), ['learnt', 'learned'])
  const be = all.find((v) => v.id === 'be')!
  assert.deepEqual(accepted(be, 'v3'), ['been'])
  assert.deepEqual(accepted(be, 'v2'), ['was', 'were'])
  assert.equal(norm('  Went. '), 'went')
})

test('every generated question can be answered', () => {
  const kinds: Kind[] = ['mcq', 'context', 'gap', 'type', 'build', 'match']
  for (let round = 0; round < 5; round++) {
    for (const verb of all) {
      for (const kind of kinds) {
        const q = makeQuestion(kind, verb, all)
        if (q.kind === 'mcq') {
          assert.equal(q.options.length, 4, verb.id)
          assert.equal(
            q.options.filter((o) => accepted(verb, q.form).includes(o)).length,
            1,
            verb.id,
          )
        } else if (q.kind === 'context') {
          const word = verb.examples[q.ex].word
          assert.equal(
            q.options.filter((o) => norm(o) === norm(word)).length,
            1,
            `${verb.id} ${word}`,
          )
          assert.equal(new Set(q.options).size, q.options.length)
        } else if (q.kind === 'build') {
          assert.equal(
            q.words.join(' ').length,
            verb.examples[q.ex].text.replace(/[.!?]$/, '').length,
          )
        } else if (q.kind === 'match') {
          assert.equal(q.verbs.length, 4)
          for (const v of q.verbs) assert.ok(q.right.includes(v[q.form]))
        }
      }
    }
  }
})
