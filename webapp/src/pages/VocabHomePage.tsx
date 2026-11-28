import clsx from 'clsx'
import { BookOpen, CheckCircle2, ChevronRight, Play, Shuffle, Target } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { PageHeader } from '@/components/layout'
import { EmptyState, ErrorState, IconTile, ProgressBar, Skeleton } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { mistakeWords, unitProgress, type Word } from '@/vocab/logic'
import { readSetting } from '@/vocab/settingsStore'
import { useDeck, useWordStats } from '@/vocab/useVocab'

const DONE_AT = 80

export function VocabHomePage() {
  const { t } = useTranslation()
  const deck = useDeck()
  const { stats } = useWordStats()
  const [lastUnit, setLastUnit] = useState<number | null>(null)

  useEffect(() => {
    void readSetting('last_unit').then((value) => value && setLastUnit(Number(value)))
  }, [])

  const units = useMemo(() => {
    const map = new Map<number, Word[]>()
    for (const word of deck.words) map.set(word.unit, [...(map.get(word.unit) ?? []), word])
    return [...map.entries()].sort(([a], [b]) => a - b)
  }, [deck.words])

  const mistakes = useMemo(() => mistakeWords(deck.words, stats, 1000).length, [deck.words, stats])

  if (deck.isPending) return <Skeleton className="h-96" />
  if (deck.error) {
    if (deck.error instanceof ApiError && deck.error.status === 404) {
      return <EmptyState icon={BookOpen} title={deck.title} text={t('vocab.notLoaded')} />
    }
    return <ErrorState error={deck.error} onRetry={deck.refetch} />
  }

  const last = units.find(([unit]) => unit === lastUnit)

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={deck.title} />
      <p className="-mt-3 text-center text-sm text-ink-soft">
        {t('vocab.subtitle', { count: deck.words.length })}
      </p>

      {last && (
        <Link
          to={`/games/menu?scope=unit:${last[0]}`}
          className="card pressable flex items-center gap-4 bg-gradient-to-r from-brand-500 to-brand-600 p-4 text-white"
        >
          <span className="grid size-12 place-items-center rounded-full bg-white/20">
            <Play size={22} fill="currentColor" className="ml-0.5" />
          </span>
          <div className="flex-1">
            <p className="text-xs font-semibold opacity-80">{t('vocab.continue')}</p>
            <p className="text-lg font-extrabold">{t('vocab.unit', { n: last[0] })}</p>
          </div>
          <span className="text-lg font-extrabold">{unitProgress(last[1], stats)}%</span>
        </Link>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Link to="/games/mixed" className="card pressable flex flex-col gap-2 p-4">
          <IconTile icon={Shuffle} tone="bg-sky-100 text-sky-600" />
          <p className="font-extrabold">{t('vocab.mixed')}</p>
          <p className="text-xs text-ink-soft">{t('vocab.mixedText')}</p>
        </Link>
        <Link
          to={mistakes ? '/games/menu?scope=mistakes' : '#'}
          aria-disabled={!mistakes}
          className={clsx(
            'card flex flex-col gap-2 p-4',
            mistakes ? 'pressable' : 'pointer-events-none opacity-60',
          )}
        >
          <IconTile icon={Target} tone="bg-rose-100 text-rose-500" />
          <p className="leading-tight font-extrabold">{t('vocab.mistakes')}</p>
          <p className="text-xs text-ink-soft">
            {mistakes ? t('vocab.mistakesText', { count: mistakes }) : t('vocab.mistakesNone')}
          </p>
        </Link>
      </div>

      <h2 className="mt-1 px-1 text-lg font-extrabold">{t('vocab.units')}</h2>
      <div className="grid grid-cols-2 gap-3">
        {units.map(([unit, unitWords]) => {
          const percent = unitProgress(unitWords, stats)
          return (
            <Link
              key={unit}
              to={`/games/menu?scope=unit:${unit}`}
              className={clsx(
                'card pressable flex flex-col gap-2 p-4',
                unit === lastUnit && 'ring-2 ring-brand-300',
              )}
            >
              <div className="flex items-center justify-between">
                <p className="font-extrabold">{t('vocab.unit', { n: unit })}</p>
                {percent >= DONE_AT ? (
                  <CheckCircle2 size={20} className="text-success" />
                ) : (
                  <ChevronRight size={18} className="text-ink-soft" />
                )}
              </div>
              <p className="text-xs text-ink-soft">
                {t('vocab.words', { count: unitWords.length })}
              </p>
              <div className="flex items-center gap-2">
                <ProgressBar value={percent} />
                <span className="w-9 shrink-0 text-right text-xs font-bold">{percent}%</span>
              </div>
            </Link>
          )
        })}
      </div>
    </div>
  )
}
