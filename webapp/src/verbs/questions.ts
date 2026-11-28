import { accepted, shuffle, type Form, type Verb } from './logic.ts'

// --- questions ------------------------------------------------------------------------------

export type Kind = 'mcq' | 'context' | 'gap' | 'type' | 'build' | 'match'

export type Question =
  | { kind: 'mcq'; verb: Verb; form: Form; options: string[] }
  | { kind: 'context'; verb: Verb; ex: number; options: string[] }
  | { kind: 'gap'; verb: Verb; ex: number }
  | { kind: 'type'; verb: Verb }
  | { kind: 'build'; verb: Verb; ex: number; words: string[] }
  | { kind: 'match'; verbs: Verb[]; form: Form; right: string[] }

const FORMS: Form[] = ['v1', 'v2', 'v3']

function regular(v1: string): string {
  if (v1.endsWith('e')) return `${v1}d`
  if (/[^aeiou]y$/.test(v1)) return `${v1.slice(0, -1)}ied`
  return `${v1}ed`
}

export function pick<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)]
}

export function makeQuestion(kind: Kind, verb: Verb, all: Verb[]): Question {
  if (kind === 'mcq') {
    const form = pick<Form>(['v2', 'v3'])
    const answer = verb[form]
    const pool = new Set<string>([
      regular(verb.v1),
      ...FORMS.map((f) => verb[f]),
      ...shuffle(all.filter((v) => v.id !== verb.id && v.v1[0] === verb.v1[0])).map((v) => v[form]),
      ...shuffle(all)
        .slice(0, 6)
        .map((v) => v[form]),
    ])
    const wrong = [...pool].filter((w) => !accepted(verb, form).includes(w)).slice(0, 3)
    return { kind, verb, form, options: shuffle([answer, ...wrong]) }
  }
  if (kind === 'context') {
    // Which form fits the sentence? Only for verbs whose forms differ in that sentence.
    const choices = [...new Set(FORMS.map((f) => verb[f]))]
    const ex = shuffle([0, 1, 2]).find(
      (i) => choices.filter((c) => c === verb[verb.examples[i].form]).length === 1,
    )
    if (choices.length < 2 || ex === undefined) return makeQuestion('mcq', verb, all)
    const options = choices.length === 2 ? [...choices, regular(verb.v1)] : choices
    return { kind, verb, ex, options: shuffle(options) }
  }
  if (kind === 'gap') return { kind, verb, ex: Math.floor(Math.random() * 3) }
  if (kind === 'type') return { kind, verb }
  if (kind === 'build') {
    const ex = Math.floor(Math.random() * 3)
    const words = verb.examples[ex].text.replace(/[.!?]$/, '').split(' ')
    return { kind, verb, ex, words: shuffle(words) }
  }
  const verbs = shuffle([verb, ...shuffle(all.filter((v) => v.id !== verb.id)).slice(0, 3)])
  const form = pick<Form>(['v2', 'v3'])
  return { kind: 'match', verbs, form, right: shuffle(verbs.map((v) => v[form])) }
}

export const KIND_INFO: Record<Kind, { title: string; text: string; icon: string }> = {
  mcq: { title: 'Test', text: "To'g'ri shaklni tanlang", icon: '🔘' },
  context: { title: 'Kontekst', text: 'Gapga mos shaklni tanlang', icon: '💬' },
  gap: { title: "Bo'sh joy", text: "Gapdagi bo'sh joyni yozing", icon: '✏️' },
  type: { title: 'Yozish', text: 'V2 va V3 ni yozing', icon: '⌨️' },
  build: { title: 'Gap tuzish', text: "So'zlarni tartib bilan qo'ying", icon: '🧩' },
  match: { title: 'Moslash', text: 'V1 ni V2/V3 bilan juftlang', icon: '🔗' },
}
