import type { Scope, Word } from '../logic'
import type { GameResult } from '../rounds'

export type Direction = 'en-uz' | 'uz-en'

export interface GameProps {
  words: Word[] // this round's words
  all: Word[] // the whole list, for distractors
  scope: Scope
  scopeKey: string
  direction: Direction
  showUnit: boolean // Mixed: label each question with its unit
  onAnswer(word: Word, correct: boolean): void
  onFinish(result: GameResult): void
}
