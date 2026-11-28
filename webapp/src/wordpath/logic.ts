/**
 * Beginner 1000: building one day's exercises. Pure functions (no React, no imports
 * outside this file's types) so they run under `node --test`.
 */

export interface PathWord {
  id: number
  unit: number // the day this word belongs to
  english: string
  uzbek: string
  example: string
  topic: string
  gap: string
  gap_wrong: string[]
}

export type Rng = () => number

export type StepKind =
  'flashcards' | 'listening' | 'quizEnUz' | 'quizUzEn' | 'gap' | 'dictation' | 'review'

/** Order of a day. Premium steps are skipped in the free version. */
export const STEPS: { kind: StepKind; premium: boolean }[] = [
  { kind: 'flashcards', premium: false },
  { kind: 'listening', premium: false },
  { kind: 'quizEnUz', premium: false },
  { kind: 'quizUzEn', premium: true },
  { kind: 'gap', premium: true },
  { kind: 'dictation', premium: true },
  { kind: 'review', premium: false },
]

export interface ChoiceQuestion {
  word: PathWord
  prompt: string
  options: string[]
  answer: number
}

export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[.,!?;:"]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** "second (time)" → "second": the word itself, without the note in brackets. */
export function bareWord(english: string): string {
  return english.replace(/\s*\([^)]*\)/g, '').trim() || english
}

/** Accepted spellings for dictation: "T-shirt" also as "t shirt" or "tshirt". */
export function isCorrectSpelling(input: string, word: PathWord): boolean {
  const target = normalize(bareWord(word.english))
  const given = normalize(input)
  if (!given) return false
  const loose = (s: string) => s.replace(/[-\s']/g, '')
  return given === target || loose(given) === loose(target)
}

/**
 * Wrong options: same topic first (harder), then any other word.
 * Never repeats a text and never matches the right answer.
 */
export function pickDistractors(
  target: PathWord,
  pool: readonly PathWord[],
  text: (w: PathWord) => string,
  count = 3,
  rng: Rng = Math.random,
): string[] {
  const taken = new Set([normalize(text(target))])
  const others = pool.filter((w) => w.id !== target.id)
  const tiers = [
    shuffle(
      others.filter((w) => w.topic === target.topic),
      rng,
    ),
    shuffle(
      others.filter((w) => w.topic !== target.topic),
      rng,
    ),
  ]
  const result: string[] = []
  for (const tier of tiers) {
    for (const word of tier) {
      if (result.length === count) return result
      const value = text(word)
      const key = normalize(value)
      if (!key || taken.has(key)) continue
      taken.add(key)
      result.push(value)
    }
  }
  return result
}

function choice(
  word: PathWord,
  prompt: string,
  right: string,
  wrong: string[],
  rng: Rng,
): ChoiceQuestion {
  const options = shuffle([right, ...wrong], rng)
  return { word, prompt, options, answer: options.indexOf(right) }
}

export function quizEnUz(word: PathWord, pool: readonly PathWord[], rng: Rng = Math.random) {
  const wrong = pickDistractors(word, pool, (w) => w.uzbek, 3, rng)
  return choice(word, word.english, word.uzbek, wrong, rng)
}

export function quizUzEn(word: PathWord, pool: readonly PathWord[], rng: Rng = Math.random) {
  const wrong = pickDistractors(word, pool, (w) => bareWord(w.english), 3, rng)
  return choice(word, word.uzbek, bareWord(word.english), wrong, rng)
}

/** Gap sentence from the list ("Can I ___ your pen?") with its own wrong options. */
export function gapQuestion(word: PathWord, pool: readonly PathWord[], rng: Rng = Math.random) {
  const right = bareWord(word.english)
  let wrong = word.gap_wrong.filter((w) => normalize(w) !== normalize(right)).slice(0, 3)
  if (wrong.length < 3) {
    const extra = pickDistractors(word, pool, (w) => bareWord(w.english), 6, rng)
    wrong = [...new Set([...wrong, ...extra])].slice(0, 3)
  }
  const prompt = word.gap || word.example.replace(new RegExp(right, 'i'), '___')
  return choice(word, prompt, right, wrong, rng)
}

/** Review: each word once, mixing both quiz directions. */
export function reviewQuestions(
  words: readonly PathWord[],
  pool: readonly PathWord[],
  rng: Rng = Math.random,
): ChoiceQuestion[] {
  return shuffle(words, rng).map((word, i) =>
    i % 2 === 0 ? quizEnUz(word, pool, rng) : quizUzEn(word, pool, rng),
  )
}

/** Fill in the full sentence for "listen again" after a gap answer. */
export function fullSentence(word: PathWord): string {
  return word.example || word.gap.replace('___', bareWord(word.english))
}
