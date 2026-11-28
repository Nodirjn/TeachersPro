/** Pure helpers and types of the irregular verbs module (no imports: unit-tested with node). */

export type Form = 'v1' | 'v2' | 'v3'
export type Level = 'A1' | 'A2' | 'B1'
export type Group = 'AAA' | 'ABB' | 'ABA' | 'ABC'
export type Status = 'new' | 'learning' | 'familiar' | 'mastered'
export type Mode =
  'flashcard' | 'mcq' | 'gap' | 'match' | 'type' | 'build' | 'timed' | 'context' | 'review'

export interface Verb {
  id: string
  v1: string
  v2: string
  v3: string
  alt: { v2: string[]; v3: string[] }
  uz: string
  ipa: Record<Form, string>
  level: Level
  group: Group
  examples: { text: string; word: string; form: Form }[]
}

export interface VerbData {
  groups: Record<Group, { name: string; text: string }>
  verbs: Verb[]
}

export function norm(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/[.!?,]+$/, '')
}

/** Accepted spellings of a form (e.g. learnt / learned, was / were). */
export function accepted(verb: Verb, form: Form): string[] {
  const main = verb[form]
  return form === 'v1' ? [main] : [main, ...verb.alt[form]]
}

export function shuffle<T>(items: T[]): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export const FORM_NAME: Record<Form, string> = {
  v1: 'V1',
  v2: 'V2 (Past Simple)',
  v3: 'V3 (Past Participle)',
}
