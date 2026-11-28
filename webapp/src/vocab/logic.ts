/**
 * Pure word-game logic: cleaning the CSV's "english" field, checking answers,
 * finding the word in its example sentence, choosing distractors and building
 * rounds. No React and no imports, so it runs under `node --test`.
 */

export interface RawWord {
  id: number
  unit: number
  english: string
  uzbek: string
  pos: string
  definition: string
  example: string
}

export interface Word extends RawWord {
  /** What students see: "(n)" markers and verb forms removed, "sb/sth" kept. */
  display: string
  /** The answer to type or pick, e.g. "participate" for "participate (in)". */
  primary: string
  /** Every accepted answer, normalised. */
  answers: string[]
  /** Irregular forms given in brackets, e.g. ["tore", "torn"]. */
  forms: string[]
  /** Main part of speech, for distractors: "n" for "n/v". */
  posKey: string
}

/** [times seen, times correct, times wrong, correct in a row] */
export type WordStats = [number, number, number, number]
export type StatsMap = Record<number, WordStats | undefined>

export type Rng = () => number

// --- Cleaning -------------------------------------------------------------------

const POS_MARK = /\s*\((?:n|v|adj|adv|phr|prep)\)/gi
const VERB_FORMS = /\s*\(([a-z]+(?:\s*-\s*[a-z]+)+)\)/i
const PLACEHOLDERS = /\b(?:sth\/doing sth|sb\/sth|doing sth|do sth|sb|sth)\b/gi

const squash = (text: string) => text.replace(/\s+/g, ' ').trim()

export function normalize(text: string): string {
  return squash(
    text
      .toLowerCase()
      .replace(/[’‘`]/g, "'")
      .replace(/[.,!?;:"]+$/g, '')
      .replace(/^[.,!?;:"]+/g, ''),
  )
}

export function displayEnglish(english: string): string {
  return squash(english.replace(POS_MARK, '').replace(VERB_FORMS, ''))
}

export function irregularForms(english: string): string[] {
  const match = english.match(VERB_FORMS)
  return match ? match[1].split('-').map((form) => form.trim().toLowerCase()) : []
}

function withoutPlaceholders(text: string): string {
  return squash(text.replace(PLACEHOLDERS, '').replace(/\(\s*\)/g, ''))
}

/** Accepted answers: optional bracketed words are left out, or kept when glued to a word. */
export function answerVariants(english: string): string[] {
  const shown = displayEnglish(english)
  const dropped = shown.replace(/\s*\([^)]*\)(?=[a-z])/gi, ' ').replace(/\s*\([^)]*\)/g, '')
  const glued = shown.replace(/\(([a-z]+)\)(?=[a-z])/gi, '$1')
  const variants = [dropped, glued.replace(/\s*\([^)]*\)/g, '')]
    .map(withoutPlaceholders)
    .map((v) => v.replace(/\s*\/\s*/g, '/'))
    .filter(Boolean)
  return [...new Set(variants)]
}

export function prepareWord(raw: RawWord): Word {
  const variants = answerVariants(raw.english)
  const primary = variants[0] ?? displayEnglish(raw.english)
  return {
    ...raw,
    display: displayEnglish(raw.english),
    primary,
    answers: [...new Set(variants.map(normalize))],
    forms: irregularForms(raw.english),
    posKey: raw.pos.split('/')[0],
  }
}

export function isCorrectSpelling(input: string, word: Word): boolean {
  return word.answers.includes(normalize(input))
}

// --- Fill the gap ------------------------------------------------------------------

export interface Gap {
  before: string
  answer: string // the word as it appears in the sentence
  after: string
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** +s, +es, +ed, +d, +ing and the irregular forms in brackets (plus the usual spelling rules). */
export function inflections(base: string, irregular: string[] = []): string[] {
  const b = base.toLowerCase()
  const forms = new Set([b, `${b}s`, `${b}es`, `${b}ed`, `${b}d`, `${b}ing`, ...irregular])
  if (b.endsWith('e')) forms.add(`${b.slice(0, -1)}ing`)
  if (/[^aeiou]y$/.test(b)) {
    forms.add(`${b.slice(0, -1)}ies`)
    forms.add(`${b.slice(0, -1)}ied`)
  }
  if (/[^aeiou][aeiou][bdgklmnprt]$/.test(b)) {
    const last = b.at(-1)
    forms.add(`${b}${last}ed`)
    forms.add(`${b}${last}ing`)
  }
  return [...forms].sort((x, y) => y.length - x.length)
}

// Common irregular verbs, used when the list gives no forms in brackets.
// Compounds work too: "overcome" uses "come", "understand" uses "stand".
const IRREGULAR: Record<string, string[]> = Object.fromEntries(
  (
    'be:am,is,are,was,were,been,being have:has,had,having do:does,did,done go:goes,went,gone ' +
    'begin:began,begun break:broke,broken bring:brought build:built buy:bought catch:caught ' +
    'choose:chose,chosen come:came cost:cost cut:cut deal:dealt dig:dug draw:drew,drawn ' +
    'dream:dreamt drink:drank,drunk drive:drove,driven eat:ate,eaten fall:fell,fallen ' +
    'feed:fed feel:felt fight:fought find:found fly:flew,flown forget:forgot,forgotten ' +
    'forgive:forgave,forgiven freeze:froze,frozen get:got,gotten give:gave,given grow:grew,grown ' +
    'hang:hung hear:heard hide:hid,hidden hit:hit hold:held hurt:hurt keep:kept know:knew,known ' +
    'lay:laid lead:led leave:left lend:lent let:let lie:lay,lain light:lit lose:lost make:made ' +
    'mean:meant meet:met pay:paid put:put quit:quit read:read ride:rode,ridden ring:rang,rung ' +
    'rise:rose,risen run:ran say:said see:saw,seen sell:sold send:sent set:set shake:shook,shaken ' +
    'shine:shone shoot:shot show:showed,shown shut:shut sing:sang,sung sink:sank,sunk sit:sat ' +
    'sleep:slept speak:spoke,spoken spend:spent spin:spun stand:stood steal:stole,stolen ' +
    'stick:stuck sting:stung strike:struck swim:swam,swum take:took,taken teach:taught ' +
    'tear:tore,torn tell:told think:thought throw:threw,thrown wake:woke,woken wear:wore,worn ' +
    'win:won wind:wound write:wrote,written bite:bit,bitten bleed:bled blow:blew,blown ' +
    'bend:bent bet:bet bind:bound burn:burnt fit:fit forbid:forbade,forbidden seek:sought ' +
    'sew:sewed,sewn slide:slid spill:spilt split:split spread:spread sweep:swept swing:swung'
  )
    .split(' ')
    .map((entry) => {
      const [base, forms] = entry.split(':')
      return [base, forms.split(',')]
    }),
)

export function irregularOf(verb: string): string[] {
  const v = verb.toLowerCase()
  if (IRREGULAR[v]) return IRREGULAR[v]
  for (const [base, forms] of Object.entries(IRREGULAR)) {
    if (base.length >= 3 && v.length > base.length && v.endsWith(base)) {
      const prefix = v.slice(0, -base.length)
      return forms.map((form) => prefix + form)
    }
  }
  return []
}

const plurals = (noun: string) => {
  const n = noun.toLowerCase()
  const forms = [n, `${n}s`, `${n}es`]
  if (/[^aeiou]y$/.test(n)) forms.push(`${n.slice(0, -1)}ies`)
  return forms
}

function gapPattern(phrase: string, word: Word): RegExp | null {
  const tokens = phrase.split(/\s+/).filter(Boolean)
  if (!tokens.length) return null
  const [head, ...rest] = tokens
  const isVerb = word.posKey === 'v' || word.posKey === 'phr'
  const headForms = inflections(head, [...word.forms, ...(isVerb ? irregularOf(head) : [])])
  const parts = [`(?:${headForms.map(escape).join('|')})`]
  rest.forEach((token, index) => {
    const last = index === rest.length - 1
    // Noun phrases such as "horror film" also appear in the plural.
    const forms = last && word.posKey === 'n' ? plurals(token) : [token]
    parts.push(`(?:${forms.map(escape).join('|')})`)
  })
  return new RegExp(`(?<![\\w'-])${parts.join('\\s+')}(?![\\w'-])`, 'i')
}

type FormKind = 'base' | 'ing' | 's' | 'past' | 'participle'

/** Which form of the word the sentence uses, e.g. "whispered" is the past of "whisper". */
export function formKind(word: Word, surface: string): FormKind {
  const base = (word.primary.split(' ')[0] ?? '').toLowerCase()
  const head = (surface.split(/\s+/)[0] ?? '').toLowerCase()
  if (head === base) return 'base'
  const irregular = word.forms.length ? word.forms : irregularOf(base)
  if (irregular.length > 1 && head === irregular[1] && head !== irregular[0]) return 'participle'
  if (irregular.includes(head)) return 'past'
  if (head.endsWith('ing')) return 'ing'
  if (head.endsWith('ed') || (head.endsWith('d') && base.endsWith('e'))) return 'past'
  if (head.endsWith('s')) return 's'
  return 'base'
}

const CVC = /^[^aeiou]*[aeiou][bdgklmnprt]$/

function inflectHead(word: Word, kind: FormKind): string {
  const base = (word.primary.split(' ')[0] ?? '').toLowerCase()
  if (kind === 'base') return base
  if (kind === 's') {
    if (/[^aeiou]y$/.test(base)) return `${base.slice(0, -1)}ies`
    if (/(s|x|z|ch|sh|o)$/.test(base)) return `${base}es`
    return `${base}s`
  }
  if (kind === 'ing') {
    if (base.endsWith('ie')) return `${base.slice(0, -2)}ying`
    if (base.endsWith('e') && !base.endsWith('ee')) return `${base.slice(0, -1)}ing`
    if (CVC.test(base)) return `${base}${base.at(-1)}ing`
    return `${base}ing`
  }
  const irregular = word.forms.length ? word.forms : irregularOf(base)
  if (irregular.length) return kind === 'participle' ? (irregular[1] ?? irregular[0]) : irregular[0]
  if (base.endsWith('e')) return `${base}d`
  if (/[^aeiou]y$/.test(base)) return `${base.slice(0, -1)}ied`
  if (CVC.test(base)) return `${base}${base.at(-1)}ed`
  return `${base}ed`
}

/**
 * Put a distractor in the same form as the answer in the sentence ("whispered" →
 * "realised", "tore"), so the right option doesn't stand out by its ending.
 */
export function inflectLike(answer: Word, surface: string, distractor: Word): string {
  const capital = /^[A-Z]/.test(surface)
  const finish = (text: string) => (capital ? text.charAt(0).toUpperCase() + text.slice(1) : text)
  const kind = formKind(answer, surface)
  if (kind === 'base') return finish(distractor.primary)
  if (kind === 's' && !['n', 'v'].includes(distractor.posKey)) return finish(distractor.primary)
  if (
    kind !== 's' &&
    !['v', 'phr'].includes(distractor.posKey) &&
    answer.posKey !== distractor.posKey
  ) {
    return finish(distractor.primary)
  }
  const [, ...rest] = distractor.primary.split(' ')
  return finish([inflectHead(distractor, kind), ...rest].join(' '))
}

export function findGap(word: Word): Gap | null {
  if (!word.example) return null
  for (const variant of answerVariants(word.english)) {
    const pattern = gapPattern(variant, word)
    const match = pattern?.exec(word.example)
    if (match) {
      return {
        before: word.example.slice(0, match.index),
        answer: match[0],
        after: word.example.slice(match.index + match[0].length),
      }
    }
  }
  return null
}

// --- Randomness ---------------------------------------------------------------------

export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

/** Words answered wrong (and not yet answered right twice in a row) come back twice as often. */
export function weightOf(stats: WordStats | undefined): number {
  return stats && stats[2] > 0 && stats[3] < 2 ? 2 : 1
}

/** Weighted sample without replacement (Efraimidis–Spirakis). */
export function weightedSample<T>(
  items: readonly T[],
  count: number,
  weight: (item: T) => number,
  rng: Rng = Math.random,
): T[] {
  return items
    .map((item) => ({ item, key: Math.pow(rng() || 1e-9, 1 / Math.max(weight(item), 1e-6)) }))
    .sort((a, b) => b.key - a.key)
    .slice(0, count)
    .map((entry) => entry.item)
}

// --- Rounds ---------------------------------------------------------------------------

/**
 * Pick `count` words spread evenly across units. A small unit's unused share goes
 * to the others; words only repeat when the round is longer than the pool.
 */
export function balancedRound(
  words: readonly Word[],
  count: number,
  stats: StatsMap,
  rng: Rng = Math.random,
): Word[] {
  if (!words.length || count <= 0) return []
  const byUnit = new Map<number, Word[]>()
  for (const word of words) byUnit.set(word.unit, [...(byUnit.get(word.unit) ?? []), word])
  const units = shuffle([...byUnit.keys()], rng)

  const quota = new Map(units.map((u) => [u, 0]))
  let left = Math.min(count, words.length)
  while (left > 0) {
    let gave = false
    for (const unit of units) {
      if (left === 0) break
      if ((quota.get(unit) ?? 0) < (byUnit.get(unit)?.length ?? 0)) {
        quota.set(unit, (quota.get(unit) ?? 0) + 1)
        left -= 1
        gave = true
      }
    }
    if (!gave) break
  }

  let picked = units.flatMap((unit) =>
    weightedSample(byUnit.get(unit) ?? [], quota.get(unit) ?? 0, (w) => weightOf(stats[w.id]), rng),
  )
  while (picked.length < count) {
    picked = picked.concat(shuffle(words, rng).slice(0, count - picked.length))
  }
  return shuffle(picked, rng).slice(0, count)
}

export function mistakeWords(words: readonly Word[], stats: StatsMap, limit = 20): Word[] {
  return words
    .filter((w) => weightOf(stats[w.id]) > 1)
    .sort((a, b) => (stats[b.id]?.[2] ?? 0) - (stats[a.id]?.[2] ?? 0))
    .slice(0, limit)
}

/** Share of a unit's words answered correctly at least once, 0..100. */
export function unitProgress(words: readonly Word[], stats: StatsMap): number {
  if (!words.length) return 0
  const known = words.filter((w) => (stats[w.id]?.[1] ?? 0) > 0).length
  return Math.round((100 * known) / words.length)
}

// --- Options --------------------------------------------------------------------------

/**
 * Wrong options from the same unit and part of speech, then neighbouring units,
 * then anything. Never two options with the same text.
 */
export function distractors(
  target: Word,
  pool: readonly Word[],
  count: number,
  text: (w: Word) => string,
  rng: Rng = Math.random,
): Word[] {
  const taken = new Set([normalize(text(target))])
  const others = pool.filter((w) => w.id !== target.id)
  const distance = (w: Word) => Math.abs(w.unit - target.unit)
  const tiers = [
    others.filter((w) => w.unit === target.unit && w.posKey === target.posKey),
    shuffle(
      others.filter((w) => w.unit !== target.unit && w.posKey === target.posKey),
      rng,
    ).sort((a, b) => distance(a) - distance(b)),
    others.filter((w) => w.unit === target.unit),
    others,
  ]
  const result: Word[] = []
  for (const [index, tier] of tiers.entries()) {
    for (const word of index === 1 ? tier : shuffle(tier, rng)) {
      if (result.length === count) return result
      const key = normalize(text(word))
      if (!key || taken.has(key)) continue
      taken.add(key)
      result.push(word)
    }
  }
  return result
}

// --- Scopes --------------------------------------------------------------------------

export type Scope =
  | { kind: 'unit'; unit: number }
  | { kind: 'mixed'; from: number; to: number; length: number }
  | { kind: 'mistakes' }

export function parseScope(value: string | null): Scope | null {
  if (!value) return null
  if (value === 'mistakes') return { kind: 'mistakes' }
  const unit = value.match(/^unit:(\d+)$/)
  if (unit) return { kind: 'unit', unit: Number(unit[1]) }
  const mixed = value.match(/^mixed:(\d+)-(\d+):(\d+)$/)
  if (mixed) {
    const [from, to, length] = mixed.slice(1).map(Number)
    if (from <= to) return { kind: 'mixed', from, to, length }
  }
  return null
}

export function scopeKey(scope: Scope): string {
  if (scope.kind === 'unit') return `unit:${scope.unit}`
  if (scope.kind === 'mixed') return `mixed:${scope.from}-${scope.to}:${scope.length}`
  return 'mistakes'
}

export function wordsInScope(scope: Scope, words: readonly Word[], stats: StatsMap): Word[] {
  if (scope.kind === 'unit') return words.filter((w) => w.unit === scope.unit)
  if (scope.kind === 'mixed') return words.filter((w) => w.unit >= scope.from && w.unit <= scope.to)
  return mistakeWords(words, stats)
}
