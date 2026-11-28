/**
 * Letter slots for spelling: the first letter of each word is given, the student
 * types the rest straight into the gaps. Pure functions, tested with `node --test`.
 */

export interface Slot {
  char: string
  /** Shown from the start: the first letter of a word, spaces and punctuation. */
  fixed: boolean
}

const isLetter = (c: string) => /[\p{L}\p{N}]/u.test(c)

export function slotLayout(answer: string): Slot[] {
  let wordStart = true
  return [...answer].map((char) => {
    const letter = isLetter(char)
    const slot = { char, fixed: !letter || wordStart }
    wordStart = !letter
    return slot
  })
}

/** How many letters the student has to type. */
export function blanks(layout: Slot[]): number {
  return layout.filter((s) => !s.fixed).length
}

/** Keep only letters, at most as many as there are gaps. */
export function cleanTyped(value: string, layout: Slot[]): string {
  return [...value].filter(isLetter).slice(0, blanks(layout)).join('')
}

/** The whole word: given letters plus what was typed, in order. */
export function mergeTyped(layout: Slot[], typed: string): string {
  const letters = [...typed]
  let k = 0
  return layout.map((s) => (s.fixed ? s.char : (letters[k++] ?? ''))).join('')
}
