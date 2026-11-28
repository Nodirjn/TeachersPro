import clsx from 'clsx'
import {
  ChevronRight,
  Keyboard,
  Layers,
  PuzzleIcon,
  TextCursorInput,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'

import { PageHeader } from '@/components/layout'
import { ErrorState, IconTile, Skeleton } from '@/components/ui'
import type { Direction } from '@/vocab/games/types'
import { scopeTitle } from '@/vocab/format'
import { parseScope, scopeKey, wordsInScope } from '@/vocab/logic'
import { GAMES, type GameId } from '@/vocab/rounds'
import { readSetting, writeSetting } from '@/vocab/settingsStore'
import { useDeck, useWordStats } from '@/vocab/useVocab'

const ICONS: Record<GameId, { icon: LucideIcon; tone: string }> = {
  flashcards: { icon: Layers, tone: 'bg-brand-100 text-brand-600' },
  gap: { icon: TextCursorInput, tone: 'bg-sky-100 text-sky-600' },
  match: { icon: PuzzleIcon, tone: 'bg-emerald-100 text-emerald-600' },
  spelling: { icon: Keyboard, tone: 'bg-amber-100 text-amber-600' },
}

export function VocabMenuPage() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const scope = parseScope(params.get('scope'))
  const deck = useDeck()
  const { stats } = useWordStats()
  const [direction, setDirection] = useState<Direction>('en-uz')

  useEffect(() => {
    void readSetting('direction').then((value) => value === 'uz-en' && setDirection('uz-en'))
  }, [])
  const unit = scope?.kind === 'unit' ? scope.unit : null
  useEffect(() => {
    if (unit !== null) writeSetting('last_unit', String(unit))
  }, [unit])

  if (!scope) return <ErrorState error={new Error('not_found')} />
  if (deck.isPending) return <Skeleton className="h-96" />
  if (deck.error) return <ErrorState error={deck.error} onRetry={deck.refetch} />

  const count = wordsInScope(scope, deck.words, stats).length
  const key = scopeKey(scope)
  const changeDirection = (value: Direction) => {
    setDirection(value)
    writeSetting('direction', value)
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={scopeTitle(scope, t)} />
      <p className="-mt-3 text-center text-sm text-ink-soft">{t('vocab.words', { count })}</p>

      <div className="card flex items-center justify-between gap-3 p-4">
        <span className="text-sm font-bold">{t('vocab.direction')}</span>
        <div className="flex rounded-full bg-brand-100/70 p-1">
          {(['en-uz', 'uz-en'] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => changeDirection(value)}
              className={clsx(
                'rounded-full px-3 py-1.5 text-sm font-bold',
                direction === value ? 'bg-brand-500 text-white' : 'text-brand-700',
              )}
            >
              {value === 'en-uz' ? t('vocab.enUz') : t('vocab.uzEn')}
            </button>
          ))}
        </div>
      </div>

      <h2 className="px-1 font-extrabold">{t('vocab.chooseGame')}</h2>
      {GAMES.map((game) => {
        const { icon, tone } = ICONS[game]
        return (
          <Link
            key={game}
            to={`/games/play/${game}?scope=${key}&dir=${direction}`}
            className="card pressable flex items-center gap-3 p-4"
          >
            <IconTile icon={icon} tone={tone} />
            <div className="min-w-0 flex-1">
              <p className="font-extrabold">{t(`vocab.games.${game}.name`)}</p>
              <p className="text-xs text-ink-soft">{t(`vocab.games.${game}.text`)}</p>
            </div>
            <ChevronRight size={20} className="text-ink-soft" />
          </Link>
        )
      })}
    </div>
  )
}
