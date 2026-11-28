import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'

import { PageHeader } from '@/components/layout'
import { ErrorState, Skeleton } from '@/components/ui'
import { EndScreen } from '@/vocab/components'
import { scopeTitle } from '@/vocab/format'
import { FillGap } from '@/vocab/games/FillGap'
import { Flashcards } from '@/vocab/games/Flashcards'
import { MatchPairs } from '@/vocab/games/MatchPairs'
import { SpellingSprint } from '@/vocab/games/SpellingSprint'
import type { Direction, GameProps } from '@/vocab/games/types'
import { parseScope, scopeKey, wordsInScope, type Word } from '@/vocab/logic'
import { buildRound, GAMES, type GameId, type GameResult } from '@/vocab/rounds'
import { useAnswerRecorder, useDeck, useWordStats } from '@/vocab/useVocab'

const COMPONENTS: Record<GameId, (props: GameProps) => React.ReactNode> = {
  flashcards: Flashcards,
  gap: FillGap,
  match: MatchPairs,
  spelling: SpellingSprint,
}

interface Round {
  id: number
  words: Word[]
}

export function VocabPlayPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { game: gameParam } = useParams()
  const [params] = useSearchParams()
  // Stable across re-renders: games build their questions from it once per round.
  const scopeParam = params.get('scope')
  const scope = useMemo(() => parseScope(scopeParam), [scopeParam])
  const direction: Direction = params.get('dir') === 'uz-en' ? 'uz-en' : 'en-uz'
  const game = GAMES.find((g) => g === gameParam)

  const deck = useDeck()
  const progress = useWordStats()
  const { record, flush } = useAnswerRecorder()
  const [round, setRound] = useState<Round | null>(null)
  const [result, setResult] = useState<GameResult | null>(null)

  const start = useCallback(
    (words?: Word[]) => {
      if (!scope || !game) return
      const pool = words ?? wordsInScope(scope, deck.words, progress.stats)
      setResult(null)
      setRound((previous) => ({
        id: (previous?.id ?? 0) + 1,
        words: words ?? buildRound(game, scope, pool, progress.stats),
      }))
    },
    [scope, game, deck.words, progress.stats],
  )

  const finish = useCallback(
    (value: GameResult) => {
      flush()
      setResult(value)
    },
    [flush],
  )

  if (!scope || !game) return <ErrorState error={new Error('not_found')} />
  if (deck.isPending || progress.isPending) return <Skeleton className="h-96" />
  if (deck.error) return <ErrorState error={deck.error} onRetry={deck.refetch} />

  if (!round) {
    // Build the first round once the data is here (stats decide which words come first).
    queueMicrotask(() => start())
    return <Skeleton className="h-96" />
  }

  const Game = COMPONENTS[game]
  const showUnit = scope.kind !== 'unit'
  const title = `${t(`vocab.games.${game}.name`)} · ${scopeTitle(scope, t)}`

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={title} />
      {result ? (
        <EndScreen
          result={result}
          showUnits={scope.kind !== 'unit'}
          onAgain={() => start()}
          onMistakes={() =>
            start([
              ...new Map(
                result.answers.filter((a) => !a.correct).map((a) => [a.word.id, a.word]),
              ).values(),
            ])
          }
          onMenu={() => navigate(-1)}
        />
      ) : round.words.length === 0 ? (
        <p className="card p-6 text-center">{t('vocab.notEnough')}</p>
      ) : (
        <Game
          key={round.id}
          words={round.words}
          all={deck.words}
          scope={scope}
          scopeKey={scopeKey(scope)}
          direction={direction}
          showUnit={showUnit}
          onAnswer={record}
          onFinish={finish}
        />
      )}
    </div>
  )
}
