import { balancedRound, findGap, type Scope, type StatsMap, type Word } from './logic'

export type GameId = 'flashcards' | 'gap' | 'match' | 'spelling'
export const GAMES: GameId[] = ['flashcards', 'gap', 'match', 'spelling']

export interface AnswerRecord {
  word: Word
  correct: boolean
  points: number // 1, or 0.5 when a hint was used
}

export interface GameResult {
  answers: AnswerRecord[]
  /** Match Pairs: total time; Spelling Sprint: number of correct words. */
  best?: { label: 'time' | 'score'; value: number; previous: number | null; isNew: boolean }
}

/** How many words a round uses, per game and scope. */
function roundSize(game: GameId, scope: Scope, available: number): number {
  if (scope.kind === 'mixed') return game === 'spelling' ? Math.max(scope.length, 60) : scope.length
  if (scope.kind === 'mistakes') return Math.min(available, game === 'spelling' ? 60 : 20)
  return { flashcards: 20, gap: 10, match: 18, spelling: 80 }[game]
}

export function quizLength(scope: Scope, deckSize: number): number {
  return scope.kind === 'mixed' ? scope.length : Math.min(10, deckSize)
}

export function buildRound(game: GameId, scope: Scope, pool: Word[], stats: StatsMap): Word[] {
  const usable = game === 'gap' ? pool.filter((w) => findGap(w)) : pool
  const size = roundSize(game, scope, usable.length)
  if (scope.kind !== 'mixed' && game !== 'spelling') {
    // Unit and mistakes rounds never repeat a word.
    return balancedRound(usable, Math.min(size, usable.length), stats)
  }
  return balancedRound(usable, size, stats)
}
